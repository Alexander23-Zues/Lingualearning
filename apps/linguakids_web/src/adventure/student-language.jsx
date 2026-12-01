import {createContext,useContext,useEffect,useState} from 'react';
import {setStudentUiLanguage} from '../i18n';

/** @type {import('react').Context<{language: 'en' | 'fil', choose: (language: 'en' | 'fil') => void} | null>} */
const StudentLocale=createContext(null);
export function StudentLanguageProvider({learnerId,children}){
  const key='linguakids.student.language.'+learnerId;
  const [language,setLanguage]=useState(()=>localStorage.getItem(key)==='en'?'en':'fil');
  useEffect(()=>{
    setStudentUiLanguage(language);
    return ()=>setStudentUiLanguage(null);
  },[language]);
  function choose(next){
    localStorage.setItem(key,next);
    setLanguage(next);
  }
  return <StudentLocale.Provider value={{language,choose}}>{children}</StudentLocale.Provider>;
}
export function useStudentLanguage(){return useContext(StudentLocale);}
export function StudentLanguageSwitch(){
  const locale=useStudentLanguage();
  if(!locale)return null;
  return <label><select aria-label="English / Tagalog" value={locale.language} onChange={event=>locale.choose(event.target.value)}>
    <option value="en">English</option><option value="fil">Tagalog</option>
  </select></label>;
}
