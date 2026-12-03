import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import App from "./App";
const user = {
  id: "fixture-user",
  name: "Fixture Administrator",
  email: "fixture@school.edu.ph",
  role: "administrator",
  status: "active",
};
function repository(state = { session: null, recovery: false }) {
  let current = { ...state };
  let activeProfile = user;
  let listener;
  return {
    config: {},
    subscribe: (fn) => {
      listener = fn;
      return () => {};
    },
    initialize: async () => current,
    profile: async () => (current.session ? activeProfile : null),
    publishLogin(profile) {
      activeProfile = profile;
      current = { session: { user: { id: profile.id, email_confirmed_at: "2026-11-27T12:00:00Z" } }, recovery: false };
      listener(current);
    },
    preferences: async () => ({
      locale: "en",
      text_scale: 1,
      muted: false,
      reduced_motion: false,
    }),
    snapshot: async () => ({
      materials: [],
      records: [],
      children: [],
      attempts: [],
      educators: [],
      models: [],
    }),
    resetEmail: vi.fn(async () => {}),
    resend: vi.fn(),
    register: vi.fn(),
    updatePassword: vi.fn(async () => {
      current = { session: null, recovery: false };
      listener(current);
    }),
    signIn: vi
      .fn()
      .mockRejectedValueOnce(new Error("Incorrect email or password."))
      .mockResolvedValueOnce(user),
    signOut: vi.fn(async () => {
      current = { session: null, recovery: false };
      listener(current);
    }),
  };
}
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/#/");
});
it('keeps an active email after a password error without offering removed sections',async()=>{
  window.location.hash='#/login';const repo=repository();render(<App repository={repo}/>);
  const input=await screen.findByRole('textbox',{name:'Email'});
  expect(screen.queryByRole('combobox',{name:'Choose your grade and section'})).toBeNull();
  fireEvent.change(input,{target:{value:'teacher@school.edu.ph'}});
  fireEvent.change(screen.getByLabelText('Password',{exact:true}),{target:{value:'fixture-password'}});
  fireEvent.click(screen.getByRole('button',{name:'Log in'}));
  await screen.findByText('Incorrect email or password.');
  expect(repo.signIn).toHaveBeenCalledExactlyOnceWith('teacher@school.edu.ph','fixture-password','learning-adult');
  expect(input.value).toBe('teacher@school.edu.ph');
});
it('explains that a former section login has been removed',async()=>{
  window.location.hash='#/admin-login';const repo=repository();render(<App repository={repo}/>);
  fireEvent.change(await screen.findByRole('textbox',{name:'Email'}),{target:{value:'mapagmahal@gmail.com'}});
  await screen.findByText(/This section login has been removed/);
  expect(screen.getByRole('button',{name:'Log in'}).disabled).toBe(true);
  expect(repo.signIn).not.toHaveBeenCalled();
});
it("blocks an incomplete educator login and registers a teacher with their own email", async () => {
  window.location.hash = "#/login";
  const repo = repository();
  render(<App repository={repo} />);
  fireEvent.change(await screen.findByRole("textbox", { name: "Email" }), {
    target: { value: "mapagmal" },
  });
  fireEvent.change(screen.getByLabelText("Password", { exact: true }), {
    target: { value: "fixture-password" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Log in" }));
  await screen.findByText("Enter your complete email address.");
  expect(repo.signIn).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("link", { name: "Create your LinguaKids account" }));
  await screen.findByRole("heading", { name: "Create your LinguaKids account" });
  fireEvent.change(screen.getByLabelText("Full name"), { target: { value: " Demo Teacher " } });
  fireEvent.change(screen.getByLabelText("Email", { exact: true }), { target: { value: "teacher@school.edu.ph" } });
  chooseSchool("educator", "Bansud", "110361");
  expect(screen.queryByLabelText("Teacher invitation code")).toBeNull();
  fireEvent.change(screen.getByRole("combobox", { name: "Grade you teach" }), { target: { value: "4" } });
  fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "Fixture-password!2" } });
  fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "Fixture-password!2" } });
  fireEvent.click(screen.getByRole("checkbox", { name: /use student profiles responsibly/ }));
  fireEvent.click(screen.getByRole("button", { name: "Create account & verify email" }));
  await screen.findByRole("heading", { name: "Check your email" });
  expect(screen.getByText(/Registration successful! Check your inbox/)).toBeTruthy();
  expect(screen.getByText("teacher@school.edu.ph")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Resend confirmation email" }));
  await waitFor(() => expect(repo.resend).toHaveBeenCalledExactlyOnceWith("teacher@school.edu.ph"));
  fireEvent.click(screen.getByRole("link", { name: "Go to login" }));
  expect(repo.register).toHaveBeenCalledExactlyOnceWith({
    name: "Demo Teacher", email: "teacher@school.edu.ph", password: "Fixture-password!2",
    deped_school_id: "110361", signup_role: "educator", grade_levels: [4],
  });
  expect((await screen.findByRole("textbox", { name: "Email" })).value).toBe("teacher@school.edu.ph");
});
it("directs offline educators to online registration with their selected grade", async () => {
  window.location.hash = "#/register?grade=4";
  const repo = {...repository(), collection: true, subscribeCollection: () => () => {}};
  render(<App repository={repo} />);

  const signupLink = await screen.findByRole("link", { name: "Open online registration" });
  expect(signupLink.getAttribute("href")).toBe("https://linguakids-production.up.railway.app/#/register?grade=4");
  expect(screen.queryByRole("button", { name: "Create account & verify email" })).toBeNull();
  expect(repo.register).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("link", { name: "Go to offline login" }));
  expect(await screen.findByRole("button", { name: "Log in" })).toBeTruthy();
});

it("preserves admin login fields after a failure and retries into the admin workspace", async () => {
  window.location.hash = "#/admin-login";
  const repo = repository();
  render(<App repository={repo} />);
  fireEvent.change(await screen.findByRole("textbox", { name: "Email" }), {
    target: { value: "fixture@school.edu.ph" },
  });
  fireEvent.change(screen.getByLabelText("Password", { exact: true }), {
    target: { value: "fixture-password" },
  });
  fireEvent.submit(
    screen.getByRole("button", { name: "Log in" }).closest("form"),
  );
  await screen.findByText("Incorrect email or password.");
  expect(screen.getByRole("textbox", { name: "Email" }).value).toBe(
    "fixture@school.edu.ph",
  );
  expect(screen.getByLabelText("Password", { exact: true }).value).toBe(
    "fixture-password",
  );
  fireEvent.submit(
    screen.getByRole("button", { name: "Log in" }).closest("form"),
  );
  await screen.findByRole("heading", { name: "Overview", level: 1 });
  expect(repo.signIn.mock.calls[1]).toEqual([
    "fixture@school.edu.ph",
    "fixture-password",
    "administrator",
  ]);
});
it("opens a dedicated reset form without sending email until explicit submission and then enforces cooldown", async () => {
  window.location.hash = "#/admin-login";
  const repo = repository();
  render(<App repository={repo} />);
  fireEvent.change(await screen.findByRole("textbox", { name: "Email" }), {
    target: { value: "fixture@school.edu.ph" },
  });
  fireEvent.click(screen.getByRole("link", { name: "Forgot password?" }));
  await screen.findByRole("heading", { name: "Reset your password" });
  expect(repo.resetEmail).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox", { name: "Account email" }).value).toBe(
    "fixture@school.edu.ph",
  );
  fireEvent.submit(
    screen.getByRole("button", { name: "Send reset link" }).closest("form"),
  );
  await screen.findByRole("heading", { name: "Check your email" });
  expect(repo.resetEmail).toHaveBeenCalledWith("fixture@school.edu.ph");
  expect(screen.getByRole("button", { name: /Resend in/ }).disabled).toBe(true);
});
it("does not expose a new-password input without a verified recovery session", async () => {
  window.location.hash = "#/reset-password";
  render(<App repository={repository()} />);
  await screen.findByRole("heading", { name: "Open your recovery email" });
  expect(screen.queryByLabelText("New password")).toBe(null);
});
it("requires a separate password login after a verified signup link", async () => {
  const educator = {...user, name: "Fixture Grade Six Teacher", role:"educator", grade_levels:[6], registered_grade:6};
  const repo = repository({
    session: null,
    recovery: false,
    emailCallback: { type: "confirmed", email: educator.email },
  });
  repo.signIn.mockReset().mockImplementation(async () => {
    repo.publishLogin(educator);
    return educator;
  });
  render(<App repository={repo} />);
  await screen.findByText("Your email is verified. Log in with the password you chose.");
  expect(window.location.hash).toBe("#/login");
  expect(screen.getByRole("textbox", { name: "Email" }).value).toBe(educator.email);
  expect(repo.signIn).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "Fixture-password!2" } });
  fireEvent.click(screen.getByRole("button", { name: "Log in" }));
  expect((await screen.findAllByText(educator.name)).length).toBeGreaterThan(0);
  await waitFor(() => expect(window.location.hash).toBe("#/workspace/home"));
  fireEvent.click(screen.getByRole("button", { name: "Sign out", exact: true }));
  await screen.findByRole("heading", { name: "Welcome back to LinguaKids" });
  await waitFor(() => expect(window.location.hash).toBe("#/login"));
  expect(repo.signOut).toHaveBeenCalledTimes(1);
});

it("preserves an initial verified recovery callback and returns administrators to their own login after completion", async () => {
  const repo = repository({
    session: { user: { id: user.id } },
    recovery: true,
  });
  render(<App repository={repo} />);
  await screen.findByRole("heading", { name: "Choose your new password" });
  await waitFor(() => expect(window.location.hash).toBe("#/reset-password"));
  fireEvent.change(screen.getByLabelText("New password", { exact: true }), {
    target: { value: "New-fixture-password!2" },
  });
  fireEvent.change(screen.getByLabelText("Confirm password", { exact: true }), {
    target: { value: "New-fixture-password!2" },
  });
  fireEvent.submit(
    screen.getByRole("button", { name: "Save new password" }).closest("form"),
  );
  await screen.findByRole("heading", { name: "Administrator login" });
  expect(repo.updatePassword).toHaveBeenCalledWith("New-fixture-password!2");
  expect(screen.getByText("Your password has been changed. Log in with your new password.")).toBeTruthy();
});
it("keeps a signed-out visitor out of administrator data", async () => {
  window.location.hash = "#/workspace/ai";
  const repo = repository();
  render(<App repository={repo} />);
  await screen.findByRole("heading", { name: "Welcome back to LinguaKids" });
  expect(window.location.hash).toBe("#/login");
});
it("opens educator registration from the unlock page without clearing the device lock", async () => {
  localStorage.setItem("linguakids.adult_locked", "true");
  window.location.hash = "#/adult-unlock";
  render(<App repository={repository()} />);
  fireEvent.click(await screen.findByRole("link", { name: "Create your LinguaKids account" }));
  await screen.findByRole("textbox", { name: "Full name" });
  fireEvent.click(screen.getByRole("link", { name: "Already registered? Log in" }));
  await screen.findByRole("heading", { name: "Return to adult controls" });
  expect(localStorage.getItem("linguakids.adult_locked")).toBe("true");
});
it("protects an active student session from account changes through registration", async () => {
  localStorage.setItem("linguakids.adult_locked", "true");
  sessionStorage.setItem("linguakids.react.child", JSON.stringify({ token: "child-fixture", owner_id: "teacher-fixture" }));
  window.location.hash = "#/adult-unlock";
  const repo = repository();
  render(<App repository={repo} />);
  fireEvent.click(await screen.findByRole("link", { name: "Create your LinguaKids account" }));
  await screen.findByText(/exit the current student session/i);
  expect(screen.queryByRole("textbox", { name: "Full name" })).toBeNull();
  expect(repo.register).not.toHaveBeenCalled();
});
it("uses an active email when verifying educator controls", async () => {
  window.location.hash = "#/adult-unlock";
  const repo = repository();
  render(<App repository={repo} />);
  fireEvent.change(await screen.findByRole("textbox", { name: "Account email" }), {
    target: { value: "teacher@school.edu.ph" },
  });
  fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "fixture-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Verify account and exit" }));
  await screen.findByText("Incorrect email or password.");
  expect(repo.signIn).toHaveBeenCalledExactlyOnceWith("teacher@school.edu.ph", "fixture-password");
});

it('offers every grade 1–6 without checking for existing teachers',async()=>{
  window.location.hash='#/register';const repo=repository();
  repo.registrationGrades=vi.fn(async()=>[1,2,3,4,5,6].map(grade_level=>({grade_level,occupied:grade_level===1})));
  render(<App repository={repo}/>);
  fireEvent.change(await screen.findByRole('combobox',{name:'Account type'}),{target:{value:'educator'}});
  const picker=screen.getByRole('combobox',{name:'Grade you teach'});
  expect(Array.from(picker.options).slice(1).map(option=>[option.value,option.disabled])).toEqual(
    [1,2,3,4,5,6].map(grade=>[String(grade),false]),
  );
  fireEvent.change(picker,{target:{value:'1'}});
  expect(picker.value).toBe('1');
  expect(repo.registrationGrades).not.toHaveBeenCalled();
});
it('keeps a failed recovery request editable and does not claim an email was sent',async()=>{
  window.location.hash='#/forgot-password';const repo=repository();
  repo.resetEmail.mockRejectedValueOnce(new Error('Email delivery is currently unavailable. Contact your administrator for help.'));
  render(<App repository={repo}/>);
  fireEvent.change(await screen.findByRole('textbox',{name:'Account email'}),{target:{value:'teacher@school.edu.ph'}});
  fireEvent.click(screen.getByRole('button',{name:'Send reset link'}));
  await screen.findByText('Email delivery is currently unavailable. Contact your administrator for help.');
  expect(screen.queryByRole('heading',{name:'Check your email'})).toBeNull();
  expect(screen.getByRole('button',{name:'Send reset link'}).disabled).toBe(false);
});
it("lets a verified Google educator choose a grade and protect student mode with a password",async()=>{
  window.history.replaceState(null,"","/#/google-setup");
  const google={id:"google-fixture",email:"google@fixture.invalid",email_confirmed_at:"2026-11-27",
    app_metadata:{provider:"google"},user_metadata:{full_name:"Teacher Google"}};
  const repo=repository({session:{user:google},recovery:false});
  repo.profile=vi.fn(async()=>null);
  repo.finishGoogleSignup=vi.fn(async()=>({...google,name:"Teacher Google",role:"educator",status:"active",grade_levels:[6]}));
  render(<App repository={repo}/>);
  expect((await screen.findByLabelText("Full name")).value).toBe("Teacher Google");
  chooseSchool("educator", "Bansud", "110361");
  fireEvent.change(screen.getByRole("combobox",{name:"Grade you teach"}),{target:{value:"6"}});
  fireEvent.change(screen.getByLabelText("Account password"),{target:{value:"Fixture-river!27"}});
  fireEvent.change(screen.getByLabelText("Confirm password"),{target:{value:"Fixture-river!27"}});
  fireEvent.click(screen.getByRole("button",{name:"Open my account"}));
  await waitFor(()=>expect(repo.finishGoogleSignup).toHaveBeenCalledWith({name:"Teacher Google",grade_levels:[6],signup_role:"educator",deped_school_id:"110361",password:"Fixture-river!27"}));
  await waitFor(()=>expect(window.location.hash).toBe("#/workspace/home"));
});

function chooseSchool(role, municipality, school) {
  fireEvent.change(screen.getByRole("combobox", {name: "Account type"}), {target: {value: role}});
  fireEvent.change(screen.getByRole("combobox", {name: "City or municipality"}), {target: {value: municipality}});
  fireEvent.change(screen.getByRole("combobox", {name: "Elementary school"}), {target: {value: school}});
}

it("opens a parent's own learning missions and keeps the educator workspace guarded", async () => {
  window.location.hash = "#/login";
  const parent = {...user, role:"parent", name:"Fixture Parent", school_name:"Calapan Central School", grade_levels:[5]};
  const repo = repository();
  repo.signIn = vi.fn(async () => parent);
  repo.snapshot = vi.fn();
  repo.rpc = vi.fn(async () => ({token:"parent-child-fixture", child:{nickname:"Explorer", grade_level:5}}));
  repo.studentRpc = vi.fn(async () => { throw new Error("Fixture learner session"); });
  render(<App repository={repo}/>);
  fireEvent.change(await screen.findByRole("textbox",{name:"Email"}),{target:{value:"parent@sample.edu.ph"}});
  fireEvent.change(screen.getByLabelText("Password",{exact:true}),{target:{value:"Fixture-river!27"}});
  fireEvent.click(screen.getByRole("button",{name:"Log in"}));
  expect(screen.queryByRole("button",{name:"Open learning missions"})).toBeNull();
  await waitFor(() => expect(window.location.hash).toBe("#/student"));
  expect(repo.rpc).toHaveBeenCalledExactlyOnceWith("open_parent_learning_session");
  expect(repo.snapshot).not.toHaveBeenCalled();
  expect(JSON.parse(sessionStorage.getItem("linguakids.react.child")).family).toBe(true);
});
