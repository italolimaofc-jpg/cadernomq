import { expect, it } from "vitest";
import {defaultStudyIcon,STUDY_ICONS,studyIconTargetKey,type StudyIconId} from "@/lib/study-icons";

const cases: [string,string,string,StudyIconId][]=[
  ["Cardiologia","Geral","Revisão","heart_anatomical"],
  ["Cardiologia","Doenças da aorta","Cardiologia","aorta"],
  ["Nefrologia","Geral","Introdução","kidneys"],
  ["Pneumologia","Geral","Revisão","lungs"],
  ["Ginecologia","Patologias benignas e malignas da mama","Questões","breast_anatomical"],
  ["Ginecologia","Geral","Endometriose","uterus"],
  ["Obstetrícia","Geral","Pré-natal","gestante"],
  ["Obstetrícia","Geral","Placenta","placenta"],
  ["Pediatria","Geral","Revisão","baby"],
  ["Pediatria","Asma na infância e adolescência","Revisão","lungs"],
  ["Clínica Médica","Geral","Doença de Graves","thyroid"],
  ["Cardiologia","Geral","Hipertensão pulmonar","lungs"],
  ["Geral","Geral","Medicina","deck"],
  ["Medicina Legal","Geral","Medicina Legal","medical_record"],
  ["Geral","Geral","Caderno organizado v1","deck"],
];
it("uses the existing anatomical glyphs from medical metadata without changing storage keys",()=>{
  for(const [area,subject,title,expected] of cases){
    const target={deckId:"fixture",title,area,subject};
    expect(defaultStudyIcon(target)).toBe(expected);
    expect(Object.hasOwn(STUDY_ICONS,expected)).toBe(true);
    expect(studyIconTargetKey(target)).toBe("deck:fixture");
  }
  expect(defaultStudyIcon({deckId:"fixture",title:"Curso::Pneumologia::Asma"})).toBe("lungs");
});
