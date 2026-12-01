import React from 'react';
import {describe,it,expect,vi,beforeAll} from 'vitest';
import {render,screen,fireEvent,within} from '@testing-library/react';
import {AdventureMap} from './AdventureMap';
import {previewAdventure} from './AdventurePreview';

beforeAll(()=>{if(!HTMLDialogElement.prototype.showModal)HTMLDialogElement.prototype.showModal=function(){this.open=true;};if(!HTMLDialogElement.prototype.close)HTMLDialogElement.prototype.close=function(){this.open=false;};});
const props=()=>({student:{id:'fictional',nickname:'Basti',grade_level:3},adventure:previewAdventure(),stars:134,connection:'online' as const,onStart:vi.fn(),onTeacher:vi.fn(),reducedMotion:true});
describe('guided student adventure',()=>{
  it('shows real supplied progress and gives a friendly locked-level explanation',()=>{
    const p=props();render(<AdventureMap {...p}/>);
    expect(screen.getByLabelText('134 bituin')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:/^Focus Level 4: Bundok/}));
    expect(screen.getByText(/Tapusin muna/)).toBeTruthy();
    expect(screen.queryByRole('button',{name:'Magpatuloy'})).toBeNull();
    expect(p.onStart).not.toHaveBeenCalled();
  });
  it('opens the tutorial and keeps every academic mission locked until it is saved',()=>{
    const p=props(),tutorial=vi.fn();
    p.adventure.tutorial_status='required';
    const {rerender}=render(<AdventureMap {...p} onTutorial={tutorial}/>);
    fireEvent.click(screen.getByRole('button',{name:/^Focus Level 2:/}));
    expect(screen.getByText(/Tapusin muna/)).toBeTruthy();
    expect(p.onStart).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:/^Focus Level 1:/}));
    fireEvent.click(screen.getByRole('button',{name:'Simulan ang tutorial'}));
    expect(tutorial).toHaveBeenCalledTimes(1);
    p.adventure.tutorial_status='complete';
    rerender(<AdventureMap {...p} onTutorial={tutorial}/>);
    expect(screen.getByRole('button',{name:/^Magpatuloy/})).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:/^Focus Level 1:/}));
    expect(screen.getByRole('button',{name:'Balikan ang gabay'})).toBeTruthy();
  });
  it('shows mission progress and offers only the next required activity',()=>{
    const p=props();
    const stage=p.adventure.stages[1];
    stage.steps[0].status='completed';
    stage.steps[1].status='current';
    stage.completed=1;
    p.adventure.current_step_id=stage.steps[1].id;
    render(<AdventureMap {...p}/>);
    fireEvent.click(screen.getByRole('button',{name:'Magpatuloy'}));
    const mission=within(screen.getByRole('dialog'));
    expect(mission.getByRole('progressbar',{name:'Progreso ng misyon'}).getAttribute('value')).toBe('1');
    expect(mission.getByText('25%')).toBeTruthy();
    expect(mission.getByRole('list',{name:'Mga kailangang gawain'}).querySelectorAll('[aria-current="step"]')).toHaveLength(1);
    fireEvent.click(mission.getByRole('button',{name:/Simulan/}));
    expect(p.onStart).toHaveBeenCalledWith(stage.steps[1]);
  });
  it('shows the requested activity category with a clear tutorial gate',()=>{
    const p=props(),tutorial=vi.fn();
    p.adventure.tutorial_status='required';
    render(<AdventureMap {...p} onTutorial={tutorial}/>);
    fireEvent.click(screen.getByRole('button',{name:'Kuwento'}));
    const stories=within(screen.getByRole('dialog',{name:'Mga kuwento'}));
    expect(tutorial).not.toHaveBeenCalled();
    fireEvent.click(stories.getByRole('button',{name:'Simulan ang tutorial'}));
    expect(tutorial).toHaveBeenCalledOnce();
    expect(p.onStart).not.toHaveBeenCalled();
  });
});
