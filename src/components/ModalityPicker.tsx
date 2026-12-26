import { FacetPicker } from "./FacetPicker";
import { modalityLabel, modalityTokens, modalityCounts, toggleModality } from "@/lib/exam-taxonomy";

export function ModalityPicker({meta, selected, onChange}: {
  meta: {kind:string;value:string;parent:string;n:number}[];
  selected: string[];
  onChange: (v:string[])=>void;
}) {
  const tokens=[...new Set([...modalityTokens(meta),...selected])];
  const byLabel=new Map(tokens.map(t=>[modalityLabel(t),t]));
  return <FacetPicker label="Modalidade" options={tokens.map(modalityLabel)} selected={selected.map(modalityLabel)}
    counts={modalityCounts(meta)} onChange={(label)=>{
      const token=byLabel.get(label);
      if(token) onChange(toggleModality(selected,token));
    }} onClear={()=>onChange([])}/>;
}