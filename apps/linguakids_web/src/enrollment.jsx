import {useId, useState} from "react";
import {grades} from "./domain";
import {uiText} from "./i18n";
import {Field} from "./ui";
import schools from "./oriental-mindoro-schools.json";

const schoolsByMunicipality = new Map();
for (const school of schools) {
  if (!schoolsByMunicipality.has(school.municipality)) schoolsByMunicipality.set(school.municipality, []);
  schoolsByMunicipality.get(school.municipality).push(school);
}
const schoolIds = new Set(schools.map(school => school.id));

export function requireEnrollment({signup_role, grade_levels, deped_school_id, student_name}) {
  if (!["parent", "educator"].includes(signup_role)) {
    throw new Error("Choose Parent or Educator.");
  }
  if (!schoolIds.has(deped_school_id)) {
    throw new Error("Choose an elementary school from the directory.");
  }
  if (grade_levels?.length !== 1 || !grades.includes(grade_levels[0])) {
    throw new Error("Choose a grade from 1 to 6.");
  }
  if (signup_role === "parent" && (typeof student_name !== "string" || !student_name.trim() || student_name.length > 40)) {
    throw new Error("Enter your child’s name (up to 40 characters).");
  }
}

export function readEnrollment(form) {
  const enrollment = {
    signup_role: form.get("signup_role"),
    deped_school_id: form.get("deped_school_id"),
    grade_levels: [Number(form.get("grade"))],
  };
  if (enrollment.signup_role === "parent") {
    enrollment.student_name = String(form.get("student_name") ?? "").trim().replace(/\s+/gu, " ");
  }
  requireEnrollment(enrollment);
  return enrollment;
}

export function EnrollmentFields({busy, defaultGrade, defaultRole, onRoleChange}) {
  const [role, setRole] = useState(defaultRole === "parent" ? "parent" : "");
  const [town, setTown] = useState("");
  const [school, setSchool] = useState("");
  const studentNameHint = useId();
  const gradeLabel = role === "educator" ? "Grade you teach" : role === "parent" ? "Your child's grade" : "Grade";

  return <fieldset className="enrollment-fields" disabled={busy}>
    <legend>{uiText("Learning setup")}</legend>
    <div className="enrollment-grid">
      <Field label="Account type">
        <select name="signup_role" value={role} required onChange={event => {
          const value=event.target.value;
          setRole(value);
          onRoleChange?.(value);
        }}>
          <option value="">{uiText("Select a role")}</option>
          <option value="parent">{uiText("Parent")}</option>
          <option value="educator">{uiText("Educator")}</option>
        </select>
      </Field>
      <Field label={gradeLabel}>
        <select name="grade" defaultValue={grades.includes(defaultGrade) ? defaultGrade : ""} required>
          <option value="">{uiText("Select a grade")}</option>
          {grades.map(grade => <option key={grade} value={grade}>{uiText("Grade {0}", [grade])}</option>)}
        </select>
      </Field>
      {role === "parent" && <div className="enrollment-student-name">
        <Field label="Child’s name" name="student_name" maxLength={40} required
          autoComplete="off" aria-describedby={studentNameHint}/>
        <small id={studentNameHint}>{uiText("A first name or nickname is enough.")}</small>
      </div>}
      <Field label="City or municipality">
        <select name="municipality" value={town} required onChange={event => {setTown(event.target.value); setSchool("");}}>
          <option value="">{uiText("Choose a city or municipality")}</option>
          {[...schoolsByMunicipality.keys()].map(name => <option key={name}>{name}</option>)}
        </select>
      </Field>
      <Field label="Elementary school">
        <select name="deped_school_id" value={school} disabled={!town} required onChange={event => setSchool(event.target.value)}>
          <option value="">{uiText(town ? "Choose a school" : "Select your municipality first")}</option>
          {(schoolsByMunicipality.get(town) ?? []).map(({id,name}) => <option key={id} value={id}>{name} · {id}</option>)}
        </select>
      </Field>
    </div>
    {role === "parent" && <small>{uiText("Your child’s grade sets the difficulty of their home missions.")}</small>}
  </fieldset>;
}
