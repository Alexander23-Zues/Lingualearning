import {EnrollmentFields, readEnrollment} from "./enrollment";
import {GoogleContinue} from "./google-continue";
import { InstallApp } from "./install-app";
import { uiText, useUiLanguage } from "./i18n";
import { useEffect, useRef, useState } from "react";
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { useApp } from "./context";
import { Brand, Button, Field, Notice, Password, Icon, Select, useAction } from "./ui";
import { grades, homeFor } from "./domain";
import { isSectionLogin, requireMailbox } from './section-logins';
import { passwordHint, passwordMinimum, requireStrongPassword } from "./account-password";

const onlineEducatorRegistration = 'https://linguakids-production.up.railway.app/#/register';

export function Landing() {
  useUiLanguage();
  const { user } = useApp();
  const [menu,setMenu] = useState(false);
  const menuRef = useRef(null);
  const scroll = (id) => (e) => {
    e.preventDefault();
    setMenu(false);
    const target=document.getElementById(id);
    target?.scrollIntoView({ behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'instant' : 'smooth' });
    target?.focus({preventScroll:true});
  };
  return (
    <div className="landing public-refresh">
      <a className="public-skip-link" href="#/" onClick={scroll('public-main')}>{uiText("Skip to content")}</a>
      <header className="public-header" onKeyDown={event=>{if(event.key==='Escape'&&menu){setMenu(false);menuRef.current?.focus();}}}>
        <Link to="/" aria-label={uiText("LinguaKids home")}>
          <Brand />
        </Link>
        <button ref={menuRef} type="button" className="public-menu-toggle" aria-label={menu?uiText('Close navigation'):uiText('Open navigation')} aria-expanded={menu} aria-controls="public-navigation" onClick={()=>setMenu(!menu)}><Icon name={menu?'close':'menu'}/></button>
        <nav id="public-navigation" aria-label={uiText("On this page")} data-open={menu}>
          <a href="#/">{uiText("Home")}</a>
          <a href="/offline.html">{uiText("Offline Library")}</a>
          <a href="#/" onClick={scroll("learn")}>{uiText("Learning")}</a>
          <a href="#/" onClick={scroll("educators")}>{uiText("For educators")}</a>
          <a href="#/" onClick={scroll('questions')}>{uiText("FAQs")}</a>
        </nav>
        <Link className="button secondary" to={user ? homeFor(user) : "/login"}>
          {user ? uiText("My workspace") : uiText("Parent or educator login")}
          <Icon name="arrow" />
        </Link>
      </header>
      <main id="public-main" tabIndex={-1}>
        <section className="hero">
          <div className="hero-copy">
            <span className="eyebrow"><Icon name="book" size={16} />{uiText("English + Filipino")} <span aria-hidden="true">·</span> {uiText("Grades 1–6")}</span>
            <h1>{uiText("A little learning.")}<br />{uiText("A world of ")}<span>{uiText("possibilities.")}</span>
            </h1>
            <p>{uiText("English and Filipino come to life through stories, playful practice, and moments of discovery. Made for Grades 1–6. Guided by you.")}</p>
            <div className="actions">
              <Link className="button" to="/register">{uiText("Start learning ")}<Icon name="arrow" />
              </Link>
              <Link className="button secondary" to="/family"><Icon name="home"/>{uiText("Learn at home")}</Link>
              <InstallApp autoShow/>
            </div>
          </div>
          <div className="public-hero-cover" aria-hidden="true">
            <img src="/assets/landing-reading-garden-v1.webp" alt="" width={1672} height={941} fetchPriority="high"/>
            <div className="public-word-sample">
              <span lang="en">Hello!</span>
              <Icon name="translate" size={22}/>
              <span lang="fil">Kumusta!</span>
            </div>
          </div>
        </section>
        <section className="intro-section" id="learn" tabIndex={-1}>
          <h2>{uiText("Curiosity belongs in every classroom.")}</h2>
          <p>{uiText("One welcoming space for reading, language, and playful learning.")}</p>
          <div className="feature-grid">
            {[
              [
                "book",
                "Stories worth sharing",
                "Bilingual lessons and illustrated stories for every grade.","read",
              ],
              [
                "game",
                "Practice that feels like play",
                "Word games, quizzes, and vocabulary activities.","match",
              ],
              [
                "chart",
                "Every little milestone",
                "Student profiles and progress that help you plan the next step.","quiz",
              ],
            ].map(([icon, title, body, art]) => (
              <article className="feature" key={title}>
                <div className="public-feature-art"><img src={`/assets/adventure/mission-art/${art}.webp`} alt="" width={600} height={400} loading="lazy"/></div>
                <div className="public-feature-copy">
                <span className="feature-icon">
                  <Icon name={icon} size={30} />
                </span>
                <h3>{uiText(title)}</h3>
                <p>{uiText(body)}</p>
                </div>
              </article>
            ))}
          </div>
        </section>
        <section className="public-teacher-section" id="educators" tabIndex={-1}>
          <div>
            <span className="eyebrow">{uiText("MADE FOR YOUR CLASSROOM")}</span>
            <h2>{uiText("You guide the journey.")}<br />{uiText("We'll bring the tools.")}</h2>
            <p>{uiText("Create lessons, welcome your students, and celebrate their progress.")}</p>
          <ol className="public-teaching-steps">
            <li><span>01</span><div><strong>{uiText("Make it your classroom")}</strong><p>{uiText("Create an educator account and student profiles for your learners.")}</p></div></li>
            <li><span>02</span><div><strong>{uiText("Find their next discovery")}</strong><p>{uiText("Choose bilingual lessons, illustrated stories, or playful word games.")}</p></div></li>
            <li><span>03</span><div><strong>{uiText("Celebrate each little step")}</strong><p>{uiText("Let students finish activities in their learning space, then review their progress.")}</p></div></li>
          </ol>
          <Link className="button" to="/register">{uiText("Create an account ")}<Icon name="arrow" />
          </Link>
          </div>
          <img className="public-classroom-art" src="/assets/adventure/mission-art/read.webp" alt="" width={600} height={400} loading="lazy"/>
        </section>
        <section className="public-faq-section" id="questions" tabIndex={-1}><div><span className="eyebrow">{uiText("A LITTLE HELP GETTING STARTED")}</span><h2>{uiText("Good questions.")}<br/>{uiText("Simple answers.")}</h2><p>{uiText("Everything you need for your first little discovery.")}</p></div><div className="public-faq-list">{[
          ['Who is LinguaKids for?','LinguaKids supports English–Filipino learning for Grades 1–6. Educators guide the experience through lessons, stories, word games, and quizzes.'],
          ['Does every child need an account?','A parent or educator signs in. Children learn through a grade-level profile without their own email account.'],
          ['How do I save a student’s progress?','Open Students & missions, choose Continue assigned mission, and let the student complete their current task. Mission progress and quiz results appear in their student record. Teacher previews do not record student grades.'],
          ['Can I create my own learning materials?','Yes. Create lessons, stories, games, vocabulary materials, and quizzes. Keep a draft, share it with your classroom, or submit it for administrator review.'],
        ].map(([question,answer])=><details key={question}><summary>{question}<Icon name="plus" size={18}/></summary><p>{answer}</p></details>)}</div></section>
        <section className="public-closing"><span aria-hidden="true">✦</span><div><h2>{uiText("Great things start with")}<br/>{uiText("a little learning.")}</h2><p>{uiText("Your next classroom discovery is waiting.")}</p></div><Link className="button" to={user?homeFor(user):'/register'}>{user?uiText('Open my workspace'):uiText('Let’s get started')}<Icon name="arrow"/></Link>
        </section>
      </main>
      <footer>
        <Brand />
        <span>{uiText("English–Filipino learning for Grades 1–6")}</span>
        <Link to="/admin-login">{uiText("Administrator access")}</Link>
      </footer>
    </div>
  );
}
export function AuthLayout({ title, subtitle, children, installPrompt = false }) {
  useUiLanguage();
  const {repository} = useApp();
  return (
    <main className="auth-layout public-auth-refresh">
      <aside className="auth-aside">
        <Link to="/" aria-label={uiText("LinguaKids home")}>
          <Brand />
        </Link>
        <div className="auth-aside-copy">
          <h2>{uiText("Growing minds.")}<br />{uiText("Brighter futures.")}</h2>
          <p>{uiText("English–Filipino learning for Grades 1–6")}</p>
        </div>
      </aside>
      <section className="auth-main">
        <div className="auth-install-tools">
          <Link className="back-link" to="/">
            <Icon name="back" />{uiText(" Back to home")}</Link>
          {!repository.collection && <InstallApp autoShow={installPrompt}/>}
        </div>
        <div className="auth-card">
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
          {children}
        </div>
      </section>
    </main>
  );
}
export function Login({ admin = false }) {
  useUiLanguage();
  const { repository, user, setUser, authError, setAuthError } = useApp(),
    navigate = useNavigate(),
    location = useLocation();
  const [params] = useSearchParams();
  const family = !admin && params.get("mode") === "family";
  const [email, setEmail] = useState(() => typeof location.state?.educatorLogin === 'string' ? location.state.educatorLogin : ""),
    [password, setPassword] = useState(""),
    [sent, setSent] = useState(false);
  const action = useAction();
  useEffect(() => {
    if (
      user?.status === "active" &&
      (admin ? user.role === "administrator" : ["educator", "parent"].includes(user.role))
    )
      navigate(homeFor(user), { replace: true });
  }, [user, admin, navigate]);
  async function submit(e) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const login = String(fields.get("username") ?? "").trim();
    const submittedPassword = String(fields.get("password") ?? "");
    setEmail(login);
    setPassword(submittedPassword);
    setAuthError("");
    await action.run(async () => {
      if (!login || !submittedPassword)
        throw new Error("Enter your email and password.");
      if (!admin && !isSectionLogin(login) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(login))
        throw new Error("Enter your complete email address.");
      const profile = await repository.signIn(
        login,
        submittedPassword,
        admin ? "administrator" : "learning-adult",
      );
      setUser(profile);
      navigate(homeFor(profile));
    });
  }
  return (
    <AuthLayout
      installPrompt={!admin}
      title={admin ? uiText("Administrator login") : family ? uiText("Learn at home") : uiText("Welcome back to LinguaKids")}
      subtitle={
        admin
          ? "Manage your LinguaKids learning community."
          : uiText(family ? "Sign in with your parent account to open your child’s missions on this phone." : "Sign in as a parent or educator.")
      }
    >
      {location.state?.passwordReset && <Notice>{uiText("Your password has been changed. Log in with your new password.")}</Notice>}
      {location.state?.emailConfirmed && <Notice>{uiText("Your email is verified. Log in with the password you chose.")}</Notice>}
      {location.state?.emailLinkError && <Notice>{uiText("If you opened a confirmation link, try logging in. To use a new link, request another email and open it in this browser.")}</Notice>}
      {location.state?.googleError && <Notice error>{uiText("Google sign-in did not finish. You can try again.")}</Notice>}
      <form onSubmit={submit} className="form-stack">
        <Field
          label={uiText("Email")}
          name="username"
          type={admin ? "email" : "text"}
          required
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={admin ? undefined : uiText("Your email address")}
          value={email}
          onChange={(e) => { setEmail(e.target.value); action.setError(""); setAuthError(""); }}
        />
        <Password
          name="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => { setPassword(e.target.value); action.setError(""); setAuthError(""); }}
        />
        <Link
          className="align-right"
          to={`/forgot-password?role=${admin ? "administrator" : "educator"}`}
          state={{ email }}
        >{uiText("Forgot password?")}</Link>
        {(action.error || authError) && (
          <Notice error>{uiText(action.error || authError)}</Notice>
        )}
        {isSectionLogin(email) && <Notice>{uiText("This section login has been removed. Use an active educator email address.")}</Notice>}
        {sent && (
          <Notice>{uiText("Confirmation email requested. Check your inbox and spam folder.")}</Notice>
        )}
        <Button disabled={action.busy || (admin && isSectionLogin(email))} type="submit">
          {action.busy ? uiText("Logging in…") : uiText("Log in")}
          <Icon name="arrow" />
        </Button>
      </form>
      {!admin && repository.signInWithGoogle && <GoogleContinue repository={repository} action={action} />}
      {!admin && (
        <div className="educator-signup">
          <Link className="button secondary" to={family ? "/register?role=parent" : "/register"}>{uiText(family ? "Create a parent account" : "Create your LinguaKids account")}</Link>
        </div>
      )}
      <div className="auth-links">
        <a href="/offline.html">{uiText("Open Offline Library")}</a>
        <Link to={admin ? "/login" : "/admin-login"}>
          {admin ? uiText("Parent or educator login") : uiText("Administrator login")}
        </Link>
        <button
          className="text-button"
          disabled={!email || action.busy || isSectionLogin(email)}
          onClick={() =>
            action.run(async () => {
              await repository.resend(email);
              setSent(true);
            })
          }
        >{uiText("Resend confirmation email")}</button>
      </div>
    </AuthLayout>
  );
}
export function Register({ setup = false }) {
  useUiLanguage();
  const { repository, locked, child } = useApp(),
    action = useAction();
  const returnPath = setup ? "/admin-login" : locked ? "/adult-unlock" : "/login";
  const [sent, setSent] = useState(false);
  const [password, setPassword] = useState(""),
    [confirm, setConfirm] = useState("");
  const [registrationParams]=useSearchParams();
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [registeredRole, setRegisteredRole] = useState(null);
  const [resent, setResent] = useState(false);
  const requestedGrade = Number(registrationParams.get('grade'));

  async function submit(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    await action.run(async () => {
      const educatorName = String(form.get("name") ?? "").trim();
      const registrationEmail = setup ? repository.config.ADMIN_SETUP_EMAIL : String(form.get("email") ?? "").trim();
      if (!educatorName || educatorName.length > 160) throw new Error("Enter your full name (up to 160 characters).");
      requireMailbox(registrationEmail);
      if (form.get("new-password") !== form.get("confirm-password")) throw new Error("The passwords do not match.");
      requireStrongPassword(form.get("new-password"));
      const enrollment = setup ? {grade_levels: []} : readEnrollment(form);
      const outcome = await repository.register({
        name: educatorName,
        email: registrationEmail,
        password: form.get("new-password"),
        ...enrollment,
      });
      setRegisteredEmail(registrationEmail);
      setRegisteredRole(enrollment.signup_role);
      setPassword("");
      setConfirm("");
      setResent(false);
      setSent(outcome?.confirmationRequested === false ? "pending" : "sent");
    });
  }
  return (
    <AuthLayout
      installPrompt={!setup && !locked && !sent}
      title={sent === "sent" ? uiText("Check your email") : sent ? uiText("Continue with your email") : setup ? uiText("Administrator setup") : uiText("Create your LinguaKids account")}
      subtitle={
        sent
          ? uiText(registeredRole === "parent" ? "Verify your email to open your child’s missions." : "Verify your email before you sign in.")
          : setup
          ? "Only a verified administrator invitation can activate this account."
          : uiText("Choose your account type, elementary school and grade in Oriental Mindoro.")
      }
    >
      {!setup && locked && child ? (
        <Notice>{uiText(child.family ? "Log out of the current learning session before registering another account." : "Exit the current student session with your adult account before registering on this device.")}{" "}
          <Link to={child.family ? "/student" : "/adult-unlock"}>{uiText(child.family ? "Back to learning" : "Return to educator controls")}</Link>
        </Notice>
      ) : setup && !repository.config.ADMIN_SETUP_EMAIL ? (
        <Notice>{uiText("Administrator setup is not configured.")}{" "}
          <Link to="/admin-login">{uiText("Open administrator login")}</Link>.
        </Notice>
      ) : !setup && repository.collection ? (
        <div className="form-stack">
          <Notice>{uiText("Create your account online so you can verify your email. For offline collection, use the educator account prepared on this laptop.")}</Notice>
          <a className="button" href={grades.includes(requestedGrade)?`${onlineEducatorRegistration}?grade=${requestedGrade}`:onlineEducatorRegistration}>
            {uiText("Open online registration")} <Icon name="arrow"/>
          </a>
          <Link to={returnPath}>{uiText("Go to offline login")}</Link>
        </div>
      ) : sent ? (
        <div className="form-stack">
          <Notice>
            <strong style={{overflowWrap:"anywhere"}}>{registeredEmail}</strong>{" "}
            {sent === "sent"
              ? uiText(registeredRole === "parent" ? "Registration successful! Open the verification link in your inbox to start learning." : "Registration successful! Check your inbox for the verification link before logging in.")
              : uiText("If this email already has an account, log in or reset your password. If verification is pending, request another confirmation email.")}
          </Notice>
          <small>{uiText("Open the LinguaKids confirmation link in the same browser you used to register. Check Spam if it is missing.")}</small>
          {resent && <Notice>{uiText("If verification is still pending, the latest confirmation link can be sent to this email.")}</Notice>}
          {action.error && <Notice error>{uiText(action.error)}</Notice>}
          <Button type="button" variant="secondary" disabled={action.busy} onClick={() => action.run(async () => {
            setResent(false);
            await repository.resend(registeredEmail);
            setResent(true);
          })}>{action.busy ? uiText("Requesting email…") : uiText("Resend confirmation email")}</Button>
          <Link className="button" to={returnPath} state={setup ? undefined : { educatorLogin: registeredEmail }}>{uiText("Go to login")}</Link>
          {!setup && <button type="button" className="text-button" disabled={action.busy} onClick={()=>{
            action.setError("");
            setSent(false);
          }}>{uiText("Use another email")}</button>}
        </div>
      ) : (
        <form onSubmit={submit} className="form-stack">
          <Field label={uiText("Full name")} name="name" required maxLength={160} autoComplete="name" />
          <Field
            label={uiText("Email")}
            name="email"
            type="email"
            required
            maxLength={254}
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            defaultValue={setup ? repository.config.ADMIN_SETUP_EMAIL : ""}
            readOnly={setup}
          />
          {!setup && <small>{uiText("Use your own working email. Open its confirmation link before logging in.")}</small>}
          {!setup && <EnrollmentFields busy={action.busy} defaultGrade={requestedGrade} defaultRole={registrationParams.get("role")} />}
          <Password
            name="new-password"
            required
            minLength={passwordMinimum}
            autoComplete="new-password"
            aria-describedby="registration-password-rules"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Password
            label={uiText("Confirm password")}
            name="confirm-password"
            required
            minLength={passwordMinimum}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
          <small id="registration-password-rules">{uiText(passwordHint)}</small>
          <label className="checkbox">
            <input type="checkbox" required />{uiText("I will use student profiles responsibly and guide learners using LinguaKids.")}</label>
          {action.error && <Notice error>{uiText(action.error)}</Notice>}
          <Button type="submit" disabled={action.busy}>
            {action.busy
              ? uiText("Creating account…")
              : uiText("Create account & verify email")}
          </Button>
        </form>
      )}
      {!sent && !setup && !repository.collection && !(locked && child) && <>
        {!locked && repository.signInWithGoogle && <GoogleContinue repository={repository} action={action} />}
        <Link className="auth-account-link" to={returnPath}>{uiText("Already registered? Log in")}</Link>
      </>}
    </AuthLayout>
  );
}
export function GoogleSetup() {
  useUiLanguage();
  const {repository,session,user,setUser}=useApp();
  const [role, setRole] = useState("");
  const navigate=useNavigate();
  const action=useAction();
  useEffect(()=>{
    if (["educator", "parent"].includes(user?.role) && user.status==="active") navigate(homeFor(user),{replace:true});
  },[user,navigate]);
  if (!session?.user?.email_confirmed_at || !repository.finishGoogleSignup) return <Navigate to="/login" replace/>;
  const validGoogleAccount=session.user.app_metadata?.provider==="google";
  return <AuthLayout title={uiText("Finish your LinguaKids profile")} subtitle={uiText("Choose your account type, elementary school and grade in Oriental Mindoro.")}>
    {user && (user.status!=="active" || !["educator", "parent"].includes(user.role)) ? <Notice error>{uiText("Use an active parent or educator account.")}</Notice> :
    !user && validGoogleAccount && <form className="form-stack" onSubmit={event=>{
      event.preventDefault();
      const fields=new FormData(event.currentTarget);
      action.run(async()=>{
        if(fields.get("password")!==fields.get("confirm")) throw new Error("The passwords do not match.");
        const enrollment = readEnrollment(fields);
        const password = enrollment.signup_role === "educator" ? fields.get("password") : undefined;
        const profile=await repository.finishGoogleSignup({name:String(fields.get("name")).trim(),password,...enrollment});
        setUser(profile);
        navigate(homeFor(profile),{replace:true});
      });
    }}>
      <p>{session.user.email}</p>
      <Field name="name" label={uiText("Full name")} defaultValue={session.user.user_metadata?.full_name||session.user.user_metadata?.name||""} maxLength={160} required autoComplete="name"/>
      <EnrollmentFields busy={action.busy} onRoleChange={setRole} />
      {role === "educator" && <>
        <p>{uiText("Set a password to exit student mode securely.")}</p>
        <Password name="password" label={uiText("Account password")} required autoComplete="new-password"/>
        <Password name="confirm" label={uiText("Confirm password")} required autoComplete="new-password"/>
      </>}
      {action.error&&<Notice error>{uiText(action.error)}</Notice>}
      <Button type="submit" disabled={action.busy}>{uiText(role === "parent" ? "Start learning" : "Open my account")}</Button>
    </form>}
    {!user&&!validGoogleAccount&&<p role="status">{uiText("Opening your account…")}</p>}
    <Button type="button" variant="ghost" disabled={action.busy} onClick={()=>action.run(async()=>{
      await repository.signOut();navigate("/login",{replace:true});
    })}>{uiText("Use another account")}</Button>
  </AuthLayout>;
}

export function ForgotPassword() {
  useUiLanguage();
  const { repository, authError } = useApp(),
    [params] = useSearchParams(),
    location = useLocation(),
    action = useAction();
  const [email, setEmail] = useState(location.state?.email || ""),
    [sent, setSent] = useState(false),
    [cooldown, setCooldown] = useState(0);
  useEffect(() => {
    if (!cooldown) return;
    const timer = setTimeout(() => setCooldown(cooldown - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);
  async function submit(e) {
    e.preventDefault();
    await action.run(async () => {
      requireMailbox(email);
      await repository.resetEmail(email.trim());
      setSent(true);
      setCooldown(60);
    });
  }
  return (
    <AuthLayout
      title={sent ? uiText("Check your email") : uiText("Reset your password")}
      subtitle="Enter the email you used for LinguaKids."
    >
      {(params.has("expired") || authError) && (
        <Notice error>{uiText("This recovery link has expired or cannot be opened here. Request a new link below.")}</Notice>
      )}
      <form onSubmit={submit} className="form-stack">
        <Field
          label={uiText("Account email")}
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        {sent && (
          <Notice>{uiText("If this account exists, a reset link has been sent. Open the latest email in this same browser. Check spam too.")}</Notice>
        )}
        {action.error && <Notice error>{uiText(action.error)}</Notice>}
        <Button disabled={action.busy || cooldown > 0} type="submit">
          {cooldown
            ? uiText("Resend in {0}s", [cooldown])
            : sent
              ? uiText("Resend reset link")
              : uiText("Send reset link")}
        </Button>
        <Link
          to={
            params.get("role") === "administrator" ? "/admin-login" : "/login"
          }
        >{uiText("Back to login")}</Link>
      </form>
    </AuthLayout>
  );
}
export function ResetPassword() {
  useUiLanguage();
  const { repository, recovery, user, setAuthError } = useApp(),
    navigate = useNavigate(),
    action = useAction();
  const [password, setPassword] = useState(""),
    [confirm, setConfirm] = useState("");
  return (
    <AuthLayout
      title={recovery ? uiText("Choose your new password") : uiText("Open your recovery email")}
      subtitle="Use the latest secure link sent to your email."
    >
      {!recovery ? (
        <Link className="button" to="/forgot-password">{uiText("Request a new reset link")}</Link>
      ) : (
        <form
          className="form-stack"
          onSubmit={(e) => {
            e.preventDefault();
            action.run(async () => {
              if (password !== confirm)
                throw new Error("The passwords do not match.");
              requireStrongPassword(password);
              const target =
                user?.role === "administrator" ? "/admin-login" : "/login";
              await repository.updatePassword(password);
              setAuthError("");
              navigate(target, { replace: true, state: { passwordReset: true } });
            });
          }}
        >
          <Password
            label={uiText("New password")}
            required
            minLength={passwordMinimum}
            autoComplete="new-password"
            aria-describedby="reset-password-rules"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Password
            label={uiText("Confirm password")}
            required
            minLength={passwordMinimum}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
          <small id="reset-password-rules">{uiText(passwordHint)}</small>
          {action.error && <Notice error>{uiText(action.error)}</Notice>}
          <Button disabled={action.busy} type="submit">
            {action.busy ? uiText("Saving…") : uiText("Save new password")}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
export function AdultUnlock() {
  useUiLanguage();
  const { unlock, user, repository, childSession, lock } = useApp(),
    navigate = useNavigate(),
    location = useLocation(),
    action = useAction();
  if (repository.preview)
    return (
      <AuthLayout title={uiText("Return to the preview workspace")}>
        <p>{uiText("This demonstration has no account password.")}</p>
        <Button
          onClick={() => {
            childSession(null);
            lock(false);
            navigate(homeFor(user));
          }}
        >{uiText("Return to workspace")}</Button>
      </AuthLayout>
    );
  return (
    <AuthLayout
      title={uiText("Return to adult controls")}
      subtitle="Verify your account to leave student mode."
    >
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          action.run(async () => {
            const profile = await unlock(f.get("email"), f.get("password"));
            navigate(homeFor(profile), { replace: true });
          });
        }}
      >
        <Field
          label={uiText("Account email")}
          type="text"
          name="email"
          required
          defaultValue={location.state?.educatorLogin || user?.email || ""}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
        />
        <Password name="password" required autoComplete="current-password" />
        {action.error && <Notice error>{uiText(action.error)}</Notice>}
        <Button disabled={action.busy} type="submit">{uiText("Verify account and exit")}</Button>
      </form>
      <Link to="/forgot-password">{uiText("Forgot password?")}</Link>
      <div className="educator-signup">
        <Link className="button secondary" to="/register">{uiText("Create your LinguaKids account")}</Link>
      </div>
    </AuthLayout>
  );
}
