'use client';
import TradeSelection from './TradeSelection';
export default function IndustrySkillsEditor({value,onChange,readOnly=false}){
 return <section data-testid="industry-skills-editor" className="space-y-3"><h3 className="font-semibold">My Trades &amp; Skills</h3><p className="text-sm text-muted-foreground">Choose your qualifications. Automatic purchases are controlled separately.</p><TradeSelection value={value?.qualifications??[]} onChange={qualifications=>onChange?.({qualifications})} readOnly={readOnly}/></section>
}
