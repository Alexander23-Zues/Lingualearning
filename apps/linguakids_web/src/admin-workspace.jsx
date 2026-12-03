import { uiText, useUiLanguage } from "./i18n";
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useApp } from './context';
import { grades, latestQuizAttempts, progressSummary } from './domain';
import { Icon, Select, Stats } from './ui';
import { latestQuizAnalytics } from './adventure/teacher-analytics';
import { RecordedActivity } from './recorded-activity';

export function AdminPagination({ page, pageCount, total, pageSize, onChange, onPageSizeChange, label = "Material pages" }) {
  useUiLanguage();
  if (!total || (pageCount <= 1 && (!onPageSizeChange || total <= 10))) return null;
  return <nav className="admin-pagination workspace-pagination" aria-label={uiText(label)}>
    <span role="status">{uiText("Showing {0}–{1} of {2}", [(page - 1) * pageSize + 1, Math.min(page * pageSize, total), total])}</span>
    {pageCount > 1 && <div className="pagination-buttons">
      <button type="button" className="button secondary" aria-label={uiText("Previous page")} disabled={page === 1} onClick={() => onChange(page - 1)}><Icon name="back" size={17}/></button>
      <label className="pagination-jump"><span>{uiText("Page")}</span><select aria-label={uiText("Jump to page")} value={page} onChange={event => onChange(Number(event.target.value))}>
        {Array.from({ length: pageCount }, (_, index) => <option key={index + 1}>{index + 1}</option>)}
      </select><span>{uiText("of {0}", [pageCount])}</span></label>
      <button type="button" className="button secondary" aria-label={uiText("Next page")} disabled={page === pageCount} onClick={() => onChange(page + 1)}><Icon name="arrow" size={17}/></button>
    </div>}
    {onPageSizeChange && <label>{uiText("Items per page")}<select value={pageSize} onChange={event=>onPageSizeChange(Number(event.target.value))}>
      {[10, 20, 40].map(size => <option key={size}>{size}</option>)}
    </select></label>}
  </nav>;
}

export function AdminSectionNav({ label, items, selected, parameter }) {
  useUiLanguage();
  const { pathname } = useLocation();
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'instant'});
  }, [selected]);
  return <nav ref={ref} className="admin-section-nav" aria-label={label}>
    {items.map(([key, title]) => <Link key={key} to={`${pathname}?${parameter}=${key}`}
      aria-current={selected === key ? 'page' : undefined}>{uiText(title)}</Link>)}
  </nav>;
}

export function AdminOverview() {
  useUiLanguage();
  const { data } = useApp();
  const educators = data.educators.filter(account => account.role === 'educator');
  const submitted = data.materials.filter(material => material.status === 'submitted').length;
  const published = data.materials.filter(material => material.status === 'published').length;
  const suspended = educators.filter(account => account.status === 'suspended').length;
  const active = data.children.filter(child => child.active);
  const activeIds = new Set(active.map(child => child.id));
  const gradeSizes = grades.map(grade => ({ grade, count: active.filter(child => Number(child.grade_level) === grade).length }));
  const largestGrade = Math.max(1, ...gradeSizes.map(({ count }) => count));
  return <div className="admin-overview">
    <div className="page-intro dashboard-intro">
      <div><h2>{uiText("Administration at a glance")}</h2><p>{uiText("Manage educator access, review teaching materials, and check participation by grade.")}</p></div>
      <Link className="button" to="/workspace/reports?view=participation"><Icon name="chart"/>{uiText("School analytics")}</Link>
    </div>
    <Stats items={[
      ['Educators', educators.length, 'users'], ['For content review', submitted, 'check'],
      ['Published materials', published, 'book'], ['Active students', active.length, 'users'],
    ]}/>
    <div className="adult-dashboard-grid">
    <div className="dashboard-main-cards">
    <RecordedActivity attempts={data.attempts.filter(attempt => activeIds.has(attempt.child_id))}/>
    <section className="panel dashboard-grade-card admin-grade-card">
      <header className="dashboard-card-header">
        <div><h3>{uiText('Active students by grade')}</h3><p>{uiText('Select a grade to see its participation and quiz results.')}</p></div>
        <span className="dashboard-chart-icon"><Icon name="chart"/></span>
      </header>
      <ul className="admin-grade-list">
        {gradeSizes.map(({ grade, count }) => (
          <li key={grade}>
            <Link to={`/workspace/reports?view=participation&grade=${grade}`} aria-label={uiText('Grade {0} participation · {1} active students', [grade, count])}>
              <span>{uiText('Grade {0}', [grade])}</span>
              <progress aria-hidden="true" max={largestGrade} value={count}/>
              <strong>{count}</strong>
              <Icon name="arrow" size={15}/>
            </Link>
          </li>
        ))}
      </ul>
    </section>
    </div>
    <div className="dashboard-side">
    <section className="panel admin-review-panel">
      <header className="dashboard-card-header"><h3>{uiText("Review & access")}</h3></header>
      <Link className="admin-task-row" to="/workspace/resources?status=submitted">
        <span className="admin-task-icon"><Icon name="check"/></span>
        <span><strong>{uiText("Submitted teaching materials")}</strong><small>{submitted ? uiText('Ready for your content review') : uiText('No materials waiting for review')}</small></span>
        <span className="admin-task-count">{submitted}</span><Icon name="arrow" size={18}/>
      </Link>
      <Link className="admin-task-row" to="/workspace/educators">
        <span className="admin-task-icon"><Icon name="users"/></span>
        <span><strong>{uiText("Educator access")}</strong><small>{educators.length}{uiText(" educator accounts · ")}{suspended}{uiText(" suspended")}</small></span><Icon name="arrow" size={18}/>
      </Link>
    </section>
    <section className="panel admin-shortcuts-panel" aria-label={uiText("Administration shortcuts")}>
      <header className="dashboard-card-header"><h3>{uiText("Administration tools")}</h3></header>
      <div className="admin-destination-grid">
      {[
        ['ai', 'AI workspace', 'Datasets, training runs, packages, and model review.', 'spark'],
        ['announcements', 'Announcements', 'Manage updates for your teaching community.', 'bell'],
        ['audit', 'Audit logs', 'Review account and system activity.', 'shield'],
      ].map(([page, title, description, icon]) => <Link className="admin-destination" key={page} to={`/workspace/${page}`}>
        <Icon name={icon}/><span><strong>{uiText(title)}</strong><small>{uiText(description)}</small></span><Icon name="arrow" size={17}/>
      </Link>)}
      </div>
    </section>
    </div>
    </div>
  </div>;
}

export function AdminParticipation() {
  useUiLanguage();
  const { data } = useApp();
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const grade = grades.includes(Number(params.get('grade'))) ? params.get('grade') : '';
  function changeGrade(event) {
    const next = new URLSearchParams(params);
    if (event.target.value) next.set('grade', event.target.value);
    else next.delete('grade');
    setParams(next, { replace: true });
    setPage(1);
  }
  const activeChildren = data.children.filter(child => child.active && (!grade || Number(child.grade_level) === Number(grade)));
  const activeIds = new Set(activeChildren.map(child => child.id));
  const activeAttempts = data.attempts.filter(attempt => activeIds.has(attempt.child_id));
  const summary = progressSummary({children: activeChildren, attempts: activeAttempts});
  const participantIds = new Set(activeAttempts.map(attempt => attempt.child_id));
  const quiz=latestQuizAnalytics(activeAttempts,activeIds);
  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(activeChildren.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  return <>
    <div className="page-intro"><div><h2>{uiText("Classroom participation")}</h2><p>{uiText("See recorded participation and the latest quiz average for each active student.")}</p></div>
      <Select label="Grade filter" value={grade} onChange={changeGrade} values={ [['','All grades'],...grades.map(level=>[level,`Grade ${level}`])] }/>
    </div>
    <Stats items={[
      ['Student profiles', summary.students, 'users'], ['Participating students', summary.participants, 'spark'],
      ['Completed activities', summary.completed, 'check'],
      ['Average latest score', quiz.average===null?'—':`${Math.round(quiz.average)}%`,'chart'],
    ]}/>
    <section className="panel"><div className="section-heading"><h2>{uiText("Participation by grade")}</h2></div>
      <div className="grade-chart">{(grade ? [Number(grade)] : grades).map(grade => {
        const children=activeChildren.filter(child=>Number(child.grade_level)===grade);
        const count=children.filter(child=>participantIds.has(child.id)).length;
        return <div key={grade}><span>{uiText("Grade ")}{grade}</span><div className="bar-track"><div style={{width:children.length?`${count/children.length*100}%`:'0%'}}/></div><strong>{count}/{children.length}</strong></div>;
      })}</div><small>{uiText("Students with at least one recorded activity.")}</small>
    </section>
    <section className="panel"><div className="section-heading"><h2>{uiText("Student participation")}</h2></div>
      <AdminPagination label="Participation pages" page={currentPage} pageCount={pageCount} total={activeChildren.length} pageSize={pageSize} onChange={setPage}/>
      <div className="table-wrap"><table><thead><tr><th>{uiText("Student")}</th><th>{uiText("Grade")}</th><th>{uiText("Participation")}</th><th>{uiText("Latest quiz average")}</th></tr></thead><tbody>
        {activeChildren.slice((currentPage - 1) * pageSize, currentPage * pageSize).map(child=>{
          const attempts=activeAttempts.filter(attempt=>attempt.child_id===child.id);
          const latest=latestQuizAttempts(attempts);
          const total=latest.reduce((count,attempt)=>count+attempt.total_count,0);
          return <tr key={child.id}><td>{child.nickname}</td><td>{child.grade_level}</td><td>{attempts.length?uiText('Started learning'):uiText('No recorded activities yet')}</td><td>{total?`${Math.round(latest.reduce((count,attempt)=>count+attempt.correct_count,0)/total*100)}%`:uiText('No quiz yet')}</td></tr>;
        })}
      </tbody></table></div>
    </section>
  </>;
}
