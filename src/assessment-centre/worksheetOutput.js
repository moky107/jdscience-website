// The student export intentionally includes only questions and marks; answers and
// source references are confined to the teacher's separate mark scheme.
export const worksheetFilename=(result,answers,extension)=>(
  result.title.replace(/[^a-zA-Z0-9 -]/g,'').trim().slice(0,80)||'Worksheet'
)+(answers?' - Mark Scheme':'')+'.'+extension;

const metadata=result=>[result.qualification,result.exam_board,result.subject].filter(Boolean).join(' · ');
const writingLines=q=>Math.min(8,Math.max(2,Number(q.marks)||1));
const markLabel=q=>q.marks+' mark'+(q.marks===1?'':'s');

export function worksheetLines(result, answers) {
  return [
    result.title+(answers?' – Mark scheme':''),
    metadata(result),
    'Total: '+result.total_marks+' marks',
    ...(answers?[]:['Name ______________________   Class __________   Date __________']),
    '',
    ...result.questions.flatMap((q,i)=>[
      String(i+1)+'. '+(answers?q.answer:q.question)+' ['+markLabel(q)+']',
      ...(answers?[]:Array(writingLines(q)).fill('_______________________________________________________________________')),
      ''
    ]),
    ...(answers&&result.sources?.length?['Sources:',...result.sources]:[])
  ].filter((line,i)=>line||i!==1);
}

export function worksheetPdf(result, answers) {
  const teal='#006760',ink='#172f42';
  const content=[
    {text:result.title+(answers?' – Mark scheme':''),fontSize:18,bold:true,margin:[0,0,0,10]},
    {text:metadata(result),fontSize:10},
    {text:'Total: '+result.total_marks+' marks',fontSize:10,margin:[0,6,0,10]},
    ...(!answers?[{text:'Name __________________________    Class __________    Date __________',fontSize:11,margin:[0,0,0,12]}]:[])
  ];
  for(const [i,q] of result.questions.entries()){
    const stack=[
      {columns:[{text:'QUESTION '+(i+1),color:teal,bold:true},{text:markLabel(q),alignment:'right'}],fontSize:10,margin:[0,12,0,6]},
      {text:answers?q.answer:q.question,lineHeight:1.2}
    ];
    if(!answers)stack.push({canvas:Array.from({length:writingLines(q)},(_,j)=>({
      type:'line',x1:0,x2:503,y1:(j+1)*20,y2:(j+1)*20,lineWidth:.5,lineColor:'#adb8bf'
    }))});
    const text=answers?q.answer:q.question;
    content.push({stack,unbreakable:text.length<700});
  }
  if(answers&&result.sources?.length)content.push(
    {text:'Source references',bold:true,color:teal,margin:[0,16,0,8]},
    ...result.sources.map(url=>({text:url,link:url,fontSize:9,margin:[0,0,0,5]}))
  );
  return {pageSize:'A4',pageMargins:[46,65,46,48],defaultStyle:{font:'Worksheet',fontSize:11,color:ink},
    info:{title:result.title,author:'JD Science'},
    header:{margin:[46,26,46,0],columns:[{text:'JD Science',color:teal,bold:true},{text:answers?'TEACHER MARK SCHEME':'STUDENT WORKSHEET',alignment:'right',fontSize:9}]},
    footer:(page,total)=>({margin:[46,12,46,0],columns:[{text:'www.jdscience.co.uk',fontSize:9},{text:'Page '+page+' of '+total,fontSize:9,alignment:'right'}]}),content};
}
