import {test} from 'node:test';
import assert from 'node:assert/strict';
import {aiMarkPatch,developmentSummary,feedbackNarrative,feedbackFirstName,nameAssignmentFeedback,markAnswer} from '../src/assessment-centre/marking.js';
import {individualResultsDocument,compactResultsDocument} from '../src/assessment-centre/resultsPdf.js';

const questions=[
 {id:'a',question_number:'1(a)',question_type:'short',marks_available:2,prompt:'Explain the meaning of atomic number'},
 {id:'b',question_number:'2',question_type:'extended',marks_available:4,prompt:'Explain how energy is transferred'},
 {id:'c',question_number:'3',question_type:'short',marks_available:2,prompt:'Describe the structure of the nucleus'},
];
function ai(q,answer,mark,details={}){
 return {question_id:q.id,student_answer:answer,...aiMarkPatch(q,{student_answer:answer},{mark,confidence:'high',evidence:'Synthetic observed evidence',feedback:mark===q.marks_available?'Correct.':'Check this point.',...details})};
}
const aGood=ai(questions[0],'number of protons',2,{topic:'atomic number',strength:'You identified the number of protons.'});
const aBad=ai(questions[0],'number of neutrons',0,{topic:'atomic number',improvement:'Atomic number counts protons, not neutrons.',next_step:'Practise distinguishing atomic number from mass number.'});
const bGood=ai(questions[1],'energy passes by conduction',4,{topic:'energy transfer',strength:'You explained particle collisions during conduction.'});
const bPartial=ai(questions[1],'particles vibrate',2,{topic:'energy transfer',strength:'You described particle vibrations.',improvement:'Your explanation omits energy transfer through particle collisions.',next_step:'Explain how neighbouring particles gain kinetic energy by collisions.'});
const bBad=ai(questions[1],'radiation everywhere',0,{topic:'energy transfer',improvement:'Distinguish conduction from radiation.',next_step:'Compare energy transfer by particles with transfer by electromagnetic waves.'});
const cGood=ai(questions[2],'protons and neutrons',2,{topic:'nuclear structure',strength:'You correctly named both particles in the nucleus.'});
const cPending=ai(questions[2],'unclear',1,{topic:'PRIVATE PENDING TOPIC',confidence:'low',strength:'UNVERIFIED STRENGTH',improvement:'UNVERIFIED GAP'});
const cBlank={question_id:'c',student_answer:'',suggested_mark:0,flag_status:'red'};
const comment=(rows,name='Amira Patel',opts={})=>feedbackNarrative(developmentSummary(questions,rows,opts),name);

test('same total and candidate name do not result in the same generic feedback',()=>{
 const first=comment([aGood,bBad,cGood]),second=comment([aBad,bGood,cBlank]);
 assert.equal(developmentSummary(questions,[aGood,bBad,cGood]).earned,4);
 assert.equal(developmentSummary(questions,[aBad,bGood,cBlank]).earned,4);
 assert.notEqual(first,second);
 assert.match(first,/^Amira, you identified the number of protons/i);
 assert.match(first,/conduction from radiation/i);
 assert.match(second,/^Amira, you explained particle collisions/i);
 assert.match(second,/protons, not neutrons/i);
 for(const text of [first,second]){assert.doesNotMatch(text,/have generally done well|have shown some understanding|however,|to improve,/i);assert.ok(text.split(/\s+/).length<=65);}
});

test('perfect, partial, zero, blank and pending performances are distinct and honest',()=>{
 const perfect=comment([aGood,bGood,cGood]);
 assert.match(perfect,/earned every available mark \(8\/8\)/i);
 assert.match(perfect,/protons/i);
 assert.doesNotMatch(perfect,/lost|gap|need to strengthen/i);
 const partial=comment([aGood,bPartial,cPending]);
 assert.match(partial,/omits energy transfer through particle collisions/i);
 assert.match(partial,/neighbouring particles gain kinetic energy/i);
 assert.doesNotMatch(partial,/UNVERIFIED|PRIVATE PENDING TOPIC/);
 assert.match(partial,/awaiting review/i);
 const zero=comment([aBad,bBad,cBlank]);
 assert.match(zero,/^Amira, you scored 0\/8/);
 assert.doesNotMatch(zero,/identified the number of protons|earned full marks/i);
 const blank=comment([aGood,bGood,cBlank]);
 assert.match(blank,/Q3.*left unanswered.*2 marks/i);
 assert.match(blank,/Attempt Q3/i);
 const pending=comment([cPending]);
 assert.match(pending,/^Amira, your work is still being marked/);
});

test('teacher overrides remove stale AI comments and manually marked scans do not invent blanks',()=>{
 const revised={...bPartial,teacher_reviewed:true,final_mark:4,teacher_note:'The revised award recognises the completed explanation.'};
 const approved=comment([aGood,revised,cGood]);assert.match(approved,/8\/8/);
 assert.doesNotMatch(approved,/omits energy transfer|neighbouring particles gain/i);
 const scan={question_id:'b',student_answer:'',suggested_mark:0,final_mark:1,teacher_reviewed:true,flag_status:'amber'};
 const feedback=comment([scan],'Amira Patel',{scanned:true});
 assert.match(feedback,/Q2.*3 marks.*1\/4/i);
 assert.doesNotMatch(feedback,/blank|left unanswered|no answer was recorded/i);
 const teacher=feedbackNarrative(developmentSummary(questions,[aGood,bPartial,cGood]),'Amira Patel','teacher');
 assert.doesNotMatch(teacher,/\b(?:you|your)\b/i);
 assert.match(teacher,/learner/i);
});

test('learner name is included in the local report, not fabricated from a reference',()=>{
 for(const ref of ['123456','AB123456','Candidate 017','Learner 42','ID 003','Unknown'])assert.equal(feedbackFirstName(ref),'');
 assert.equal(feedbackFirstName('Chloë Müller (C123)'),'Chloë');
 assert.match(comment([aGood,bGood,cGood],'AB123456'),/^You earned/);
 assert.equal(nameAssignmentFeedback('You linked the evidence to criterion P2.','Chloë Müller (C123)'),'Chloë, you linked the evidence to criterion P2.');
 assert.equal(nameAssignmentFeedback('You linked the evidence to criterion P2.','AB123456'),'You linked the evidence to criterion P2.');
 assert.equal(nameAssignmentFeedback('Chloë, you linked the evidence to criterion P2.','Chloë Müller'),'Chloë, you linked the evidence to criterion P2.');
});

test('rule-marked questions identify actual correct evidence and specific correction without extra AI',()=>{
 const qs=[{id:'x',question_number:'4',question_type:'numerical',prompt:'Calculate the mass',marks_available:2,expected_answer:'42'}, {id:'y',question_number:'5',question_type:'short',prompt:'Name the reaction products',marks_available:2,expected_answer:'water; carbon dioxide'}];
 const rows=qs.map((q,i)=>({question_id:q.id,student_answer:['42','water'][i],...markAnswer(q,['42','water'][i]),...(i===1?{teacher_reviewed:true,final_mark:1}:{})}));
 const result=feedbackNarrative(developmentSummary(qs,rows),'Amira Patel');
 assert.match(result,/calculated the required value of 42 correctly/i);
 assert.match(result,/carbon dioxide/i);
 assert.doesNotMatch(result,/generic|revisit the criteria/i);
});

test('teacher screen and both PDF report structures use identical per-candidate scan feedback',()=>{
 const data={assessment:{id:'fixture',type:'exam',workflow:'markit',title:'Synthetic cohort',total_marks:8},questions};
 const submitted={student_name:'Amira Patel (C123)',status:'submitted',total_mark:4,percentage:50,answers:[aGood,bBad,cGood],work_key:'assessments/scans/synthetic.pdf'};
 const expected=comment(submitted.answers,submitted.student_name,{scanned:true});
 for(const doc of [individualResultsDocument(data,submitted),compactResultsDocument(data,submitted)]){
   assert.ok(doc.content.some(item=>item.text===expected),'PDF exactly equals screen narrative');
 }
});
