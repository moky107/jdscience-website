import {worksheetDocument} from '../assessment/worksheet.js';

export function draftDocuments(draft){
  const student=worksheetDocument({
    title:draft.title,instructions:draft.instructions,
    questions:draft.questions.map(q=>({prompt:q.prompt,marks:q.marks_available,lines:q.question_type==='mcq'?1:Math.min(14,Math.max(3,q.marks_available*2))}))
  });
  const teacher=worksheetDocument({
    title:draft.title.slice(0,105)+' — mark scheme', instructions:'Teacher copy. Accept valid equivalent responses where appropriate.',
    questions:draft.questions.map(q=>({marks:q.marks_available,lines:0,prompt:q.prompt+'\n\nModel answer: '+q.model_answer+'\n\nMarking criteria:\n'+q.criteria.map(c=>'• '+c.point+' ['+c.marks+']').join('\n')+'\n\nExpected response for auto marking: '+q.expected_answer}))
  });
  teacher.content[1]={text:'Total: '+draft.questions.reduce((n,q)=>n+q.marks_available,0)+' marks',bold:true};
  const head=teacher.header;
  teacher.header={...head,stack:[{columns:[{text:'JD Science',bold:true,color:'#006760'},{text:'TEACHER MARK SCHEME',fontSize:9,alignment:'right'}]},head.stack[1]]};
  return {student,teacher};
}
export function draftQuestions(draft){
  return draft.questions.map((q,i)=>({
    question_number:String(i+1),prompt:q.prompt,question_type:q.question_type,
    marks_available:q.marks_available,expected_answer:q.expected_answer,tolerance:q.tolerance||0
  }));
}
export async function outputPDF(draft,which){
  // The existing JD Science PDF renderer already uses locally hosted fonts.
  const {default:pdfMake}=await import('pdfmake/build/pdfmake');
  const base=window.location.origin+'/fonts/worksheet/DejaVuSans';
  pdfMake.addFonts({Worksheet:{normal:base+'.ttf',bold:base+'-Bold.ttf'}});
  return pdfMake.createPdf(draftDocuments(draft)[which]);
}
