export const newPrompt = () => ({prompt:'', marks:'', lines:4});
export const blankSheet = () => ({title:'',instructions:'',questions:[newPrompt()]});

// Only copy student-facing fields. Never spread a scheme or a saved record here.
export function fromScheme(scheme) {
  return {
    title:scheme.title, instructions:'',
    questions:scheme.questions.map(q=>({
      prompt:q.prompt || '', marks:q.criteria.length || '',
      lines:Math.min(14,Math.max(3,q.criteria.length*2))
    }))
  };
}

export function worksheetDocument({title,instructions,questions}) {
  if (!title.trim() || title.length>120) throw Error('Enter a title of up to 120 characters.');
  if (!questions.length || questions.length>100) throw Error('Include 1 to 100 questions.');
  const ink='#172f42', teal='#006760';
  const rule=(y,colour='#a0abb2')=>({type:'line',x1:0,x2:503,y1:y,y2:y,lineWidth:0.6,lineColor:colour});
  const content=[
    {text:title.trim(),fontSize:19,bold:true,margin:[0,0,0,16]},
    {text:'Name ________________________     Class __________     Date __________',fontSize:11},
    {text:instructions.trim(),margin:[0,15,0,0],fontSize:11}
  ];
  questions.forEach(({prompt,marks,lines},i)=>{
    if (!prompt.trim()) throw Error('Enter the text for question '+(i+1)+'.');
    if (marks!=='' && (!Number.isInteger(+marks)||+marks<1||+marks>100))
      throw Error('Enter 1 to 100 marks or leave marks blank.');
    if (!Number.isInteger(+lines)||+lines<0||+lines>16) throw Error('Choose 0 to 16 lines.');
    const label=marks===''?'':marks+(+marks===1?' mark':' marks');
    const stack=[
      {columns:[{text:'QUESTION '+(i+1),color:teal,bold:true},{text:label,alignment:'right'}],fontSize:10,margin:[0,20,0,6]},
      {text:prompt.trim(),lineHeight:1.22}
    ];
    if (+lines) stack.push({canvas:Array.from({length:+lines},(_,n)=>rule(23*(n+1)))});
    // Keep ordinary questions and their writing space together. Large prompts may flow.
    const estimate=prompt.split('\n').reduce((sum,line)=>sum+1+Math.floor(line.length/38),0);
    content.push({stack,unbreakable:estimate*20+lines*23<590});
  });
  return {
    pageSize:'A4',pageMargins:[46,76,46,60],
    info:{title:title.trim(),author:'JD Science'},
    defaultStyle:{font:'Worksheet',fontSize:12,color:ink},
    header:{margin:[46,32,46,0],stack:[
      {columns:[{text:'JD Science',bold:true,color:teal},{text:'STUDENT WORKSHEET',fontSize:9,alignment:'right'}]},
      {canvas:[rule(10,teal)]}
    ]},
    footer:(page,count)=>({margin:[46,16,46,0],fontSize:9,color:ink,columns:[
      {text:'www.jdscience.co.uk'},{text:'Page '+page+' of '+count,alignment:'right'}
    ]}),
    content
  };
}
