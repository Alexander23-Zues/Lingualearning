import {useCallback, useEffect, useId, useRef, useState} from "react";
import {stopSpeech} from "./speech";
import {Button} from "./ui";
import {PhotoVocabularyCard} from "./PhotoVocabularyCard";
import {PhotoReference} from "./PhotoReference";
import {photoObjectName} from "./object-vocabulary";

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const PHOTO_LIMIT = 12_000_000;
const INITIAL_FOCUS = {x: .5, y: .5, size: .75, selected: false};
const CAMERA_SHIFTS = {ArrowLeft: [-.08, 0], ArrowRight: [.08, 0], ArrowUp: [0, -.08], ArrowDown: [0, .08]};
const SCENE_OBJECTS = new Set(["chair", "bench", "couch", "dining table", "bed", "tv", "sink", "refrigerator", "toilet", "potted plant"]);

function focusBounds({x, y, size}) {
  const start = center => Math.min(1 - size, Math.max(0, center - size / 2));
  return {left: start(x), top: start(y), size};
}

const clampPosition = value => Math.max(0, Math.min(1, value));

function pointerPosition(event) {
  if (event.detail === 0) return {x: .5, y: .5};
  const {left, top, width, height} = event.currentTarget.getBoundingClientRect();
  if (!width || !height) return null;
  return {x: clampPosition((event.clientX - left) / width), y: clampPosition((event.clientY - top) / height)};
}

function focusCamera(track, point) {
  const modes = track?.getCapabilities?.().focusMode;
  if (!modes?.length || !track.applyConstraints) return;
  const mode = ["single-shot", "continuous"].find(value => modes.includes(value));
  if (mode) void track.applyConstraints({advanced: [{focusMode: mode, pointsOfInterest: [point]}]}).catch(() => {});
}

function prepareScanner() {
  void import("./scan-objects").then(({warmObjectScanner}) => warmObjectScanner()).catch(() => {});
}

function cameraErrorKind(error) {
  switch (error?.name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return window.self === window.top ? "denied" : "embedded";
    case "NotFoundError":
      return "missing";
    case "NotReadableError":
    case "AbortError":
      return "unavailable";
    default:
      return "failed";
  }
}

export function StudentPhotoTool({language, grade}) {
  const [selection, setSelection] = useState({name: null, target: "fil"});
  return <div className="translator-workspace">
    <ObjectTranslator language={language} grade={grade} target={selection.target} selected={selection.name}
      onUse={(item, target) => {
        stopSpeech();
        setSelection({name: item.en, target});
      }}
      onReset={() => setSelection(current => ({...current, name: null}))}/>
  </div>;
}

export function ObjectTranslator({language, target, selected, grade, disabled = false, onUse, onReset, onBusyChange}) {
  const input = useRef(null);
  const captureInput = useRef(null);
  const video = useRef(null);
  const camera = useRef(null);
  const cameraRequest = useRef(0);
  const scanRequest = useRef(0);
  const cameraId = useId();
  const cameraHintId = useId();
  const cameraHelpId = useId();
  const headingId = useId();
  const [cameraState, setCameraState] = useState("closed");
  const [cameraIssue, setCameraIssue] = useState("");
  const [referenceMode, setReferenceMode] = useState(false);
  const [referenceKind, setReferenceKind] = useState("book");
  const [cameraAspect, setCameraAspect] = useState(16 / 9);
  const [focus, setFocus] = useState(INITIAL_FOCUS);
  const [scanState, setScanState] = useState("");
  const [photoResult, setPhotoResult] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [pendingPreview, setPendingPreview] = useState("");
  const cameraOpen = cameraState !== "closed";
  const crop = focusBounds(focus);
  const busy = cameraOpen || ["scanning", "comparing"].includes(scanState);
  const say = (en, fil) => language === "fil" ? fil : en;
  const active = photoResult?.objects.find(item => item.en === selected);
  const box = active?.box;
  const preview = photoResult?.preview || pendingPreview;

  const releaseCamera = useCallback(() => {
    cameraRequest.current++;
    camera.current?.getTracks().forEach(track => track.stop());
    camera.current = null;
    if (video.current) video.current.srcObject = null;
  }, []);

  useEffect(() => () => {
    scanRequest.current++;
    releaseCamera();
  }, [releaseCamera]);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  useEffect(() => {
    if (!photo || !URL.createObjectURL) {
      setPendingPreview("");
      return;
    }
    const url = URL.createObjectURL(photo.blob);
    setPendingPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  useEffect(() => {
    if (cameraState === "preview" && video.current) video.current.srcObject = camera.current;
  }, [cameraState]);

  const messages = {
    scanning: say("Looking for objects…", "Naghahanap ng mga bagay…"),
    comparing: say("Comparing with similar photos…", "Inihahambing sa mga kahawig na larawan…"),
    compareEmpty: say("I couldn’t find a reliable match. Tap Upload photo and choose a clearer picture.",
      "Walang sapat na tugma. Pindutin ang Mag-upload ng larawan at pumili ng mas malinaw na kuha."),
    ready: say("Tap the photo to check another object, or change the language.", "Pindutin ang larawan para suriin ang ibang bagay, o palitan ang wika."),
    empty: say("I couldn’t recognize an object. Tap Upload photo and choose a clear picture of the whole object.",
      "Walang nakilalang bagay. Pindutin ang Mag-upload ng larawan at pumili ng malinaw na kuha ng buong bagay."),
    targetEmpty: say("I couldn’t identify that object. Tap Upload photo and choose a closer, clearer picture.",
      "Hindi ko nakilala ang bagay. Pindutin ang Mag-upload ng larawan at pumili ng malinaw na kuha mula sa mas malapit."),
    invalid: say("Choose a JPG, PNG, or WebP photo up to 12 MB.", "Pumili ng JPG, PNG, o WebP na hanggang 12 MB."),
    failed: say("Couldn’t check this photo. Try again or tap Upload photo.",
      "Hindi nasuri ang larawan. Subukan ulit o pindutin ang Mag-upload ng larawan."),
    unreadable_photo: say("This photo couldn’t be opened. Take a new photo or choose a different file.",
      "Hindi mabuksan ang larawan. Kumuha ulit o pumili ng ibang file."),
    models_unavailable: say("The object scanner couldn’t start. Retry this photo.",
      "Hindi nagbukas ang scanner. Suriin ulit ang larawang ito."),
  };
  const cameraHelp = {
    denied: [say("Camera access is off", "Naka-block ang camera"),
      say("In the browser’s site settings, set Camera to Allow, then try again. On a phone, also check the browser’s camera permission in device settings.",
        "Sa settings ng site sa browser, piliin ang Camera → Allow, saka subukan ulit. Sa phone, tingnan din ang camera permission ng browser sa settings ng device.")],
    embedded: [say("Camera access is blocked in this preview", "Naka-block ang camera sa preview na ito"),
      say("Open LinguaKids in its own browser tab, then allow Camera in the site settings.",
        "Buksan ang LinguaKids sa sariling browser tab, saka payagan ang Camera sa settings ng site.")],
    insecure: [say("Live camera needs a secure connection", "Kailangan ng secure na koneksyon para sa live camera"),
      say("Open LinguaKids using its HTTPS address, or choose a photo here.",
        "Buksan ang HTTPS link ng LinguaKids o pumili ng larawan dito.")],
    unsupported: [say("Live camera is unavailable here", "Hindi available ang live camera dito"),
      say("Open LinguaKids in Chrome, Edge, or Safari, or choose a photo here.",
        "Buksan ang LinguaKids sa Chrome, Edge, o Safari, o pumili ng larawan dito.")],
    missing: [say("No camera was found", "Walang nakitang camera"),
      say("Connect or enable a camera, then try again.", "Ikonekta o i-on ang camera, saka subukan ulit.")],
    unavailable: [say("The camera couldn’t start", "Hindi nagbukas ang camera"),
      say("Close other apps or tabs using the camera and try again. Check the device’s camera settings if it still won’t open.",
        "Isara ang ibang app o tab na gumagamit ng camera, saka subukan ulit. Tingnan ang camera settings ng device kung ayaw pa rin.")],
    failed: [say("Couldn’t open the camera", "Hindi mabuksan ang camera"),
      say("Try again or choose a photo to continue.", "Subukan ulit o pumili ng larawan para magpatuloy.")],
  }[cameraIssue];
  const embedded = window.self !== window.top;

  function closeCamera() {
    releaseCamera();
    setCameraState("closed");
  }

  async function openCamera() {
    if (disabled || busy) return;
    if (window.isSecureContext === false) {
      setCameraIssue("insecure");
      return;
    }
    const policy = document.permissionsPolicy ?? document.featurePolicy;
    if (policy?.allowsFeature?.("camera") === false) {
      setCameraIssue(embedded ? "embedded" : "unsupported");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraIssue(embedded ? "embedded" : "unsupported");
      return;
    }
    stopSpeech();
    setCameraIssue("");
    setFocus(INITIAL_FOCUS);
    setCameraAspect(16 / 9);
    setCameraState("opening");
    const request = ++cameraRequest.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: {facingMode: {ideal: "environment"}, width: {ideal: 1280}},
      });
      if (request !== cameraRequest.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      camera.current = stream;
      setCameraState("preview");
      if (!referenceMode) prepareScanner();
    } catch (error) {
      if (request !== cameraRequest.current) return;
      closeCamera();
      setCameraIssue(cameraErrorKind(error));
    }
  }

  async function scanPhoto(blob, options, compare = false) {
    const request = ++scanRequest.current;
    onReset();
    setCameraIssue("");
    setPhotoResult(null);
    setPendingPreview("");
    if (!PHOTO_TYPES.includes(blob.type) || !blob.size || blob.size > PHOTO_LIMIT) {
      setPhoto(null);
      setScanState("invalid");
      return;
    }
    setPhoto({blob, options, compare, id:request});
    stopSpeech();
    if (referenceMode) {
      setScanState("");
      return;
    }
    setScanState(compare ? "comparing" : "scanning");
    try {
      let result = {objects: []};
      let detectorError;
      if (!compare) {
        try {
          const {scanObjects} = await import("./scan-objects");
          result = options ? await scanObjects(blob, options) : await scanObjects(blob);
        } catch (error) {
          if (error?.code !== "models_unavailable") throw error;
          detectorError = error;
        }
      }
      if (request !== scanRequest.current) return;
      const needsConfirmation = options?.target && result.objects.some(item =>
        SCENE_OBJECTS.has(item.en));
      const mightBeFlower = result.objects[0]?.en === "potted plant";
      if (!compare && !needsConfirmation && !mightBeFlower) {
        const first = result.objects.find(item => item.en !== "person");
        if (first) {
          const detail = await import("./visual-search")
            .then(({refinePhotoObject}) => refinePhotoObject(blob, options?.target, first.en))
            .catch(() => null);
          if (request !== scanRequest.current) return;
          if (detail && !result.objects.some(item => item.en === detail.en)) {
            result = {...result, objects: result.objects.map(item => item === first ? detail : item)};
          }
        }
      }
      if (compare || needsConfirmation || mightBeFlower || result.objects.every(item => item.en === "person")) {
        setScanState("comparing");
        const match = await import("./visual-search")
          .then(({searchPhotoObjects}) => needsConfirmation
            ? searchPhotoObjects(blob, options.target, {online: false})
            : searchPhotoObjects(blob, options?.target, {online: compare}))
          .catch(error => {
            if (compare) throw error;
            return null;
          });
        if (request !== scanRequest.current) return;
        const onlyRegionGuess = needsConfirmation && result.objects[0]?.evidence === "target-region";
        if ((match && (!mightBeFlower || options?.target || compare || match.en === "flower")) || onlyRegionGuess) {
          result = {...result, objects: match ? [match] : []};
        }
      }
      if (options?.focused) result = {...result, objects: result.objects.filter(item => item.en !== "person")};
      if (!result.objects.length) {
        if (detectorError) throw detectorError;
        setScanState(compare ? "compareEmpty" : options?.target ? "targetEmpty" : "empty");
        return;
      }
      setPhotoResult(result);
      onUse(result.objects.find(item => item.en !== "person") ?? result.objects[0], target);
      setScanState("ready");
    } catch (error) {
      if (request !== scanRequest.current) return;
      setScanState(["unreadable_photo", "models_unavailable"].includes(error?.code) ? error.code : "failed");
    }
  }

  function updateCameraAspect(frame) {
    if (frame.videoWidth && frame.videoHeight) setCameraAspect(frame.videoWidth / frame.videoHeight);
  }

  function choosePhoto(event) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file && !disabled && !busy) void scanPhoto(file);
  }

  function cameraReady(frame) {
    if (!frame.videoWidth || !frame.videoHeight) return;
    updateCameraAspect(frame);
    setCameraState(state => state === "preview" ? "ready" : state);
  }

  function selectTarget(event) {
    const point = pointerPosition(event);
    if (!point) return;
    setFocus(previous => ({...previous, ...point, selected: true}));
    focusCamera(camera.current?.getVideoTracks?.()[0], point);
  }

  function selectPhotoObject(event) {
    const point = pointerPosition(event);
    if (photo && point) void scanPhoto(photo.blob, {focused: true, target: {x: 100 * point.x, y: 100 * point.y}});
  }

  function nudgeFocus(event) {
    if (!Object.hasOwn(CAMERA_SHIFTS, event.key)) return;
    event.preventDefault();
    const [dx, dy] = CAMERA_SHIFTS[event.key];
    setFocus(previous => ({...previous, selected: true,
      x: clampPosition(previous.x + dx), y: clampPosition(previous.y + dy)}));
  }

  async function takePhoto() {
    const frame = video.current;
    if (cameraState !== "ready" || !frame?.videoWidth || !frame.videoHeight) return;
    const request = cameraRequest.current;
    setCameraState("capturing");
    try {
      const canvas = document.createElement("canvas");
      const x = Math.round(crop.left * frame.videoWidth);
      const y = Math.round(crop.top * frame.videoHeight);
      const width = Math.max(1, Math.round((crop.left + crop.size) * frame.videoWidth) - x);
      const height = Math.max(1, Math.round((crop.top + crop.size) * frame.videoHeight) - y);
      const targetPoint = focus.selected ? {
        x: clampPosition((focus.x * frame.videoWidth - x) / width) * 100,
        y: clampPosition((focus.y * frame.videoHeight - y) / height) * 100,
      } : null;
      const scale = Math.min(1, 1280 / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      canvas.getContext("2d").drawImage(frame, x, y, width, height, 0, 0, canvas.width, canvas.height);
      const photo = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.92));
      if (request !== cameraRequest.current) return;
      closeCamera();
      if (photo) void scanPhoto(photo, targetPoint ? {focused: true, target: targetPoint} : {focused: true});
      else setScanState("failed");
    } catch {
      if (request !== cameraRequest.current) return;
      closeCamera();
      setScanState("failed");
    }
  }

  return <section className="translator-scan" aria-labelledby={headingId}>
    <h3 id={headingId} className="translator-scan-title">{referenceMode
      ? say("Read labels and look up references", "Basahin ang label at hanapin ang sanggunian")
      : say("Find and translate objects", "Kilalanin at isalin ang mga bagay")}</h3>
    <div className="translator-scan-actions photo-purpose" role="group"
      aria-label={say("Scan type", "Uri ng pag-scan")} hidden={cameraOpen}>
      {[false,true].map(value=><Button key={String(value)} type="button" variant="secondary" aria-pressed={referenceMode===value}
        disabled={disabled || busy} onClick={()=>{
          if (referenceMode===value) return;
          onReset();stopSpeech();setPhoto(null);setPhotoResult(null);setPendingPreview("");setScanState("");setReferenceMode(value);
        }}>{value ? say("Labels & references", "Mga label at sanggunian") : say("Objects", "Mga bagay")}</Button>)}
    </div>
    <input type="file" accept={PHOTO_TYPES.join(",")} hidden ref={input}
      aria-label={say("Choose a photo of objects", "Pumili ng larawan ng mga bagay")} disabled={disabled || busy}
      onChange={choosePhoto}/>
    <div className="translator-scan-actions translator-photo-entry" hidden={cameraOpen}>
      <Button type="button" icon="camera" disabled={disabled || busy}
        aria-describedby={cameraHelp ? cameraHelpId : undefined} onClick={openCamera}>
        {cameraHelp ? say("Retry camera", "Subukan ulit") : say("Open camera", "Buksan ang camera")}
      </Button>
      <Button type="button" variant="secondary" icon="upload" disabled={disabled || busy} onClick={() => {
        if (!referenceMode) prepareScanner();
        input.current?.click();
      }}>
        {say("Upload photo", "Mag-upload ng larawan")}
      </Button>
    </div>
    {!cameraOpen && cameraHelp && <div className="translator-camera-help">
      <div id={cameraHelpId} role="status">
        <strong>{cameraHelp[0]}</strong>
        <p>{cameraHelp[1]}</p>
      </div>
      {cameraIssue === "embedded" && <a className="button secondary"
        href={window.location.pathname + window.location.hash} target="_blank" rel="noopener noreferrer">
        {say("Open in a browser tab", "Buksan sa browser tab")}
      </a>}
      {"capture" in HTMLInputElement.prototype && <>
        <input ref={captureInput} type="file" accept={PHOTO_TYPES.join(",")} capture="environment" hidden
          aria-label={say("Device camera photo", "Larawan mula sa camera ng device")}
          disabled={disabled || busy} onChange={choosePhoto}/>
        <Button type="button" variant="secondary" icon="camera" disabled={disabled || busy}
          onClick={() => captureInput.current?.click()}>
          {say("Take photo on this device", "Kumuha ng larawan sa device")}
        </Button>
      </>}
    </div>}
    {cameraOpen ? <div className="translator-camera" id={cameraId}>
      {cameraState === "opening" && <p id={cameraHintId} role="status">
        {say("Choose Allow when your browser asks to use the camera.", "Piliin ang Allow kapag humingi ng camera permission ang browser.")}
      </p>}
      {cameraState !== "opening" && <div className="translator-camera-preview" style={{
        "--camera-aspect": cameraAspect, "--camera-max-width": `${36 * cameraAspect}dvh`,
      }}>
        <video ref={video} aria-label={say("Camera preview", "Preview ng camera")} autoPlay muted playsInline
          onLoadedMetadata={event => updateCameraAspect(event.currentTarget)}
          onLoadedData={event => cameraReady(event.currentTarget)}
          onCanPlay={event => cameraReady(event.currentTarget)}/>
        {["ready", "capturing"].includes(cameraState) && <button type="button" className="translator-camera-selector"
          aria-label={say("Choose an object in the camera", "Pumili ng bagay sa camera")} aria-describedby={cameraHintId}
          aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
          disabled={cameraState !== "ready"} onClick={selectTarget} onKeyDown={nudgeFocus}>
          <span aria-hidden="true" className="translator-camera-frame" style={{
            left: crop.left * 100 + "%", top: crop.top * 100 + "%",
            width: crop.size * 100 + "%", height: crop.size * 100 + "%",
          }}/>
          {focus.selected && <span aria-hidden="true" className="translator-camera-target"
            style={{left: focus.x * 100 + "%", top: focus.y * 100 + "%"}}/>}
        </button>}
      </div>}
      <div className="translator-scan-actions translator-capture-actions">
        {cameraState !== "opening" && <Button type="button" icon="camera" disabled={cameraState !== "ready"} onClick={takePhoto}>
          {focus.selected ? say("Scan this object", "Suriin ang bagay na ito") : say("Scan selected area", "Suriin ang nasa frame")}
        </Button>}
        <Button type="button" variant="secondary" onClick={closeCamera}>{say("Close camera", "Isara ang camera")}</Button>
      </div>
      {cameraState !== "opening" && <p id={cameraHintId} role="status">{cameraState === "preview"
        ? say("Starting the camera preview…", "Binubuksan ang preview ng camera…")
        : focus.selected
          ? say("Object selected. Keep it in the frame, then scan.", "Napili na ang bagay. Panatilihin ito sa frame, saka i-scan.")
          : say("Tap the object and keep it inside the frame.", "Pindutin ang bagay at panatilihin ito sa loob ng frame.")}</p>}
      {cameraState === "ready" && <div className="translator-scan-actions translator-frame-sizes" role="group"
        aria-label={say("Frame size", "Laki ng frame")}>
        {[.5, .75].map(size => <Button key={size} type="button" variant="secondary" aria-pressed={focus.size === size}
          onClick={() => setFocus(previous => ({...previous, size}))}>
          {size === .5 ? say("Small frame", "Maliit na frame") : say("Large frame", "Malaking frame")}
        </Button>)}
      </div>}
    </div> : !cameraHelp && (scanState ? <p role="status" className="translator-scan-status"
      data-error={!["scanning", "comparing", "ready"].includes(scanState)}>
      {messages[scanState]}
    </p> : <div className="translator-photo-directions">
      <p>{referenceMode
        ? say("Point the camera at the label, title, or caption you want to read.", "Itapat ang camera sa label, pamagat, o caption na gusto mong basahin.")
        : say("Open the camera, tap the object on screen, then scan it.", "Buksan ang camera, pindutin ang bagay sa screen, saka i-scan ito.")}</p>
      <p>{say("If the camera doesn’t recognize it, tap Upload photo and choose a clear picture.",
        "Kapag walang nakilala ang camera, pindutin ang Mag-upload ng larawan at pumili ng malinaw na kuha.")}</p>
    </div>)}
    {!cameraOpen && (preview || photoResult) && <div className="translator-object-result">
      {preview && <div className="translator-object-image" style={photoResult?.height ? {
        "--preview-width": Math.min(300, 210 * photoResult.width / photoResult.height) + "px",
      } : undefined}>
        <img src={preview} width={photoResult?.width} height={photoResult?.height} alt={say("Object photo preview", "Preview ng larawan ng bagay")}/>
        {photo && !busy && !referenceMode && <button type="button" className="translator-camera-selector"
          aria-label={say("Select an object in the photo", "Pumili ng bagay sa larawan")}
          disabled={disabled} onClick={selectPhotoObject} />}
        {box && <div className="translator-object-box" aria-hidden="true"
          style={{left: box.left + "%", top: box.top + "%", width: box.width + "%", height: box.height + "%"}}/>}
      </div>}
      {photoResult && <div className="translator-object-options">
        <strong>{say("Show the name in", "Ipakita ang pangalan sa")}</strong>
        <div className="translator-scan-actions translator-object-languages" role="group" aria-label={say("Object translation language", "Wika ng salin")}>
          {["en", "fil"].map(code => <Button key={code} type="button" variant="secondary" disabled={disabled}
            aria-pressed={target === code} onClick={() => onUse(active || photoResult.objects[0], code)}>
            {code === "en" ? "English" : "Tagalog"}
          </Button>)}
        </div>
        <div className="translator-scan-actions" role="group" aria-label={say("Objects found", "Mga nakitang bagay")}>
          {photoResult.objects.map(item => <Button key={item.en} type="button" variant="secondary" disabled={disabled}
            lang={target} aria-pressed={selected === item.en} onClick={() => onUse(item, target)}>{photoObjectName(item, target)}</Button>)}
        </div>
      </div>}
    </div>}
    {!cameraOpen && referenceMode && <PhotoReference key={photo?.id} image={photo?.blob} language={language}
      kind={referenceKind} onKindChange={setReferenceKind}/>}
    {!referenceMode && !busy && photo && <div className="translator-scan-actions">
      <Button type="button" variant="secondary" icon="letters" disabled={disabled} onClick={()=>{
        stopSpeech();
        setScanState("");
        setPhotoResult(null);
        setReferenceKind("label");
        setReferenceMode(true);
      }}>{say("Read a label or caption", "Basahin ang label o caption")}</Button>
      {["failed", "models_unavailable"].includes(scanState) && <Button type="button" variant="secondary" disabled={disabled}
        onClick={() => scanPhoto(photo.blob, photo.options, photo.compare)}>
        {say("Retry photo", "Suriin ulit ang larawan")}
      </Button>}
      {(scanState === "ready" || scanState === "compareEmpty" || scanState === "empty" || scanState === "targetEmpty") &&
        <Button type="button" variant="secondary" disabled={disabled} onClick={() => scanPhoto(photo.blob, photo.options, true)}>
          {say("Find similar objects online", "Maghanap ng kahawig na bagay online")}
        </Button>}
    </div>}
    {!busy && active && <PhotoVocabularyCard item={active} language={language} target={target} grade={grade} disabled={disabled}/>}
  </section>;
}
