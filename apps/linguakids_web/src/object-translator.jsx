import {useCallback, useEffect, useId, useRef, useState} from "react";
import {stopSpeech} from "./speech";
import {Button} from "./ui";
import {PhotoVocabularyCard} from "./PhotoVocabularyCard";

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const PHOTO_LIMIT = 12_000_000;
const INITIAL_FOCUS = {x: .5, y: .5, size: .75, selected: false};
const CAMERA_SHIFTS = {ArrowLeft: [-.08, 0], ArrowRight: [.08, 0], ArrowUp: [0, -.08], ArrowDown: [0, .08]};
const SCENE_OBJECTS = new Set(["chair", "bench", "couch", "dining table", "bed", "tv", "sink", "refrigerator", "toilet"]);

function focusBounds({x, y, size}) {
  const start = center => Math.min(1 - size, Math.max(0, center - size / 2));
  return {left: start(x), top: start(y), size};
}

const clampPosition = value => Math.max(0, Math.min(1, value));

function prepareScanner() {
  void import("./scan-objects").then(({warmObjectScanner}) => warmObjectScanner()).catch(() => {});
}

export function ObjectTranslator({language, target, selected, grade, disabled, onUse, onReset, onBusyChange}) {
  const input = useRef(null);
  const video = useRef(null);
  const camera = useRef(null);
  const cameraRequest = useRef(0);
  const scanRequest = useRef(0);
  const cameraId = useId();
  const cameraHintId = useId();
  const headingId = useId();
  const [cameraState, setCameraState] = useState("closed");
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
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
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
    compareEmpty: say("I couldn’t find a reliable match. Try a photo from another angle.",
      "Walang sapat na tugma. Subukang kumuha ng larawan mula sa ibang anggulo."),
    ready: say("Choose an object or change its language.", "Pumili ng bagay o palitan ang wika."),
    empty: say("I couldn’t recognize an object. Keep the whole object in the frame and try again in good light.",
      "Walang nakilalang bagay. Isama ang buong bagay sa larawan at subukan ulit sa maliwanag na lugar."),
    targetEmpty: say("I couldn’t recognize the object you tapped. Open the camera again and tap the middle of the object.",
      "Hindi ko nakilala ang pinili mong bagay. Buksan ulit ang camera at pindutin ang gitna ng bagay."),
    invalid: say("Choose a JPG, PNG, or WebP photo up to 12 MB.", "Pumili ng JPG, PNG, o WebP na hanggang 12 MB."),
    failed: say("Couldn’t check this photo. Try the scan again.", "Hindi nasuri ang larawan. Subukan ulit ang scan."),
    unreadable_photo: say("This photo couldn’t be opened. Take a new photo or choose a different file.",
      "Hindi mabuksan ang larawan. Kumuha ulit o pumili ng ibang file."),
    models_unavailable: say("The object scanner couldn’t start. Retry this photo.",
      "Hindi nagbukas ang scanner. Suriin ulit ang larawang ito."),
    cameraDenied: say("Camera access was denied. You can choose a photo instead.",
      "Hindi pinayagan ang camera. Puwede kang pumili ng naka-save na larawan."),
    cameraFailed: say("Couldn’t open the camera. Try again or choose a photo.",
      "Hindi mabuksan ang camera. Subukan ulit o pumili ng larawan."),
  };

  function closeCamera() {
    releaseCamera();
    setCameraState("closed");
  }

  async function openCamera() {
    if (disabled || busy) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanState("cameraFailed");
      return;
    }
    stopSpeech();
    setScanState("");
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
      prepareScanner();
    } catch (error) {
      if (request !== cameraRequest.current) return;
      closeCamera();
      setScanState(error?.name === "NotAllowedError" ? "cameraDenied" : "cameraFailed");
    }
  }

  async function scanPhoto(blob, options, compare = false) {
    const request = ++scanRequest.current;
    onReset();
    setPhotoResult(null);
    setPendingPreview("");
    if (!PHOTO_TYPES.includes(blob.type) || !blob.size || blob.size > PHOTO_LIMIT) {
      setPhoto(null);
      setScanState("invalid");
      return;
    }
    setPhoto({blob, options, compare});
    stopSpeech();
    setScanState(compare ? "comparing" : "scanning");
    try {
      let result = {objects: []};
      if (!compare) {
        const {scanObjects} = await import("./scan-objects");
        result = options ? await scanObjects(blob, options) : await scanObjects(blob);
      }
      if (request !== scanRequest.current) return;
      const needsConfirmation = options?.target && result.objects.some(item =>
        item.evidence === "target-region" && SCENE_OBJECTS.has(item.en));
      if (compare || needsConfirmation || result.objects.every(item => item.en === "person")) {
        setScanState("comparing");
        const match = await import("./visual-search")
          .then(({searchPhotoObjects}) => needsConfirmation
            ? searchPhotoObjects(blob, options.target, {online: false})
            : searchPhotoObjects(blob, options?.target))
          .catch(error => {
            if (compare) throw error;
            return null;
          });
        if (request !== scanRequest.current) return;
        if (match || needsConfirmation) result = {...result, objects: match ? [match] : []};
      }
      if (!result.objects.length) {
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

  function selectTarget(event) {
    if (event.detail === 0) {
      setFocus(previous => ({...previous, selected: true}));
      return;
    }
    const {left, top, width, height} = event.currentTarget.getBoundingClientRect();
    if (!width || !height) return;
    const x = clampPosition((event.clientX - left) / width);
    const y = clampPosition((event.clientY - top) / height);
    setFocus(previous => ({...previous, x, y, selected: true}));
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
    <h3 id={headingId} className="translator-scan-title">{say("Find and translate objects", "Kilalanin at isalin ang mga bagay")}</h3>
    <input type="file" accept={PHOTO_TYPES.join(",")} hidden ref={input}
      aria-label={say("Choose a photo of objects", "Pumili ng larawan ng mga bagay")} disabled={disabled || busy}
      onChange={event => {
        const photo = event.target.files?.[0];
        event.target.value = "";
        if (photo && !disabled && !busy) void scanPhoto(photo);
      }}/>
    <div className="translator-scan-actions">
      <Button type="button" variant="secondary" icon="camera" disabled={disabled || busy}
        aria-expanded={cameraOpen} aria-controls={cameraOpen ? cameraId : undefined} onClick={openCamera}>
        {say("Open camera", "Buksan ang camera")}
      </Button>
      <Button type="button" variant="secondary" icon="folder" disabled={disabled || busy} onClick={() => {
        prepareScanner();
        input.current?.click();
      }}>
        {say("Choose photo", "Pumili ng larawan")}
      </Button>
    </div>
    {cameraOpen ? <div className="translator-camera" id={cameraId}>
      <div className="translator-camera-preview" style={{
        "--camera-aspect": cameraAspect, "--camera-max-width": `${36 * cameraAspect}dvh`,
      }}>
        <video ref={video} aria-label={say("Camera preview", "Preview ng camera")} autoPlay muted playsInline
          onLoadedMetadata={event => updateCameraAspect(event.currentTarget)}
          onCanPlay={event => {
            updateCameraAspect(event.currentTarget);
            setCameraState(state => state === "preview" ? "ready" : state);
          }}/>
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
      </div>
      <p id={cameraHintId} role="status">{cameraState === "opening"
        ? say("Allow camera access to continue.", "Payagan ang camera para magpatuloy.")
        : focus.selected
          ? say("Object selected. Keep it in the frame, then scan.", "Napili na ang bagay. Panatilihin ito sa frame, saka i-scan.")
          : say("Tap the middle of the object. You can also aim with the arrow keys.",
            "Pindutin ang gitna ng bagay. Puwede ring gamitin ang mga arrow key.")}</p>
      {cameraState === "ready" && <div className="translator-scan-actions translator-frame-sizes" role="group"
        aria-label={say("Frame size", "Laki ng frame")}>
        {[.5, .75].map(size => <Button key={size} type="button" variant="secondary" aria-pressed={focus.size === size}
          onClick={() => setFocus(previous => ({...previous, size}))}>
          {size === .5 ? say("Small frame", "Maliit na frame") : say("Large frame", "Malaking frame")}
        </Button>)}
      </div>}
      <div className="translator-scan-actions">
        <Button type="button" icon="camera" disabled={cameraState !== "ready"} onClick={takePhoto}>
          {focus.selected ? say("Scan this object", "Suriin ang bagay na ito") : say("Scan selected area", "Suriin ang nasa frame")}
        </Button>
        <Button type="button" variant="secondary" onClick={closeCamera}>{say("Close camera", "Isara ang camera")}</Button>
      </div>
    </div> : <p role="status" className="translator-scan-status" data-error={Boolean(scanState && !["scanning", "comparing", "ready"].includes(scanState))}>
      {messages[scanState] || say("Take a photo or choose one to find out what’s in it.", "Kumuha o pumili ng larawan para kilalanin ang mga bagay dito.")}
    </p>}
    {!cameraOpen && (preview || photoResult) && <div className="translator-object-result">
      {preview && <div className="translator-object-image" style={photoResult?.height ? {
        "--preview-width": Math.min(300, 210 * photoResult.width / photoResult.height) + "px",
      } : undefined}>
        <img src={preview} width={photoResult?.width} height={photoResult?.height} alt={say("Object photo preview", "Preview ng larawan ng bagay")}/>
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
            lang={target} aria-pressed={selected === item.en} onClick={() => onUse(item, target)}>{item[target]}</Button>)}
        </div>
      </div>}
    </div>}
    {!busy && photo && <div className="translator-scan-actions">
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
