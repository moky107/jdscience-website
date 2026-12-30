import {test} from 'node:test';
import assert from 'node:assert/strict';
import {completedPaperPlan,overlayPlacement,wrapCanvasText} from '../src/assessment-centre/completedPaper.js';
import {pack} from '../src/assessment-centre/response.js';
test('placed typed answers and drawings retain exact coordinates, plain and separate responses are available as continuations',()=>{
 const qs=[{id:'1',question_number:'1',area:{page:2,x:.1,y:.2,w:.8,h:.1}},{id:'2',question_number:'2'},{id:'3',question_number:'3'}];
 const answers={'1':pack('Mapped answer',[{p:1,x:200,y:300,t:'Placed text'},{p:2,d:[0,0,500,500]}]),'2':pack('Sidebar response',[{p:1,s:true,d:[0,0,20,20]}]),'3':pack('',[{p:3,x:100,y:200,t:'Out-of-range response'}])};
 const {pages,extra}=completedPaperPlan(qs,answers,2);
 assert.equal(pages[0][0].text,'Placed text');assert.equal(pages[0][0].x,.2);assert.equal(pages[0][0].y,.3);
 assert.equal(pages[1][0].text,'Mapped answer');assert.deepEqual(pages[1][1].points,[0,0,500,500]);
 assert.deepEqual(extra.map(x=>x.reason),['Answer entered outside the original paper','Separate drawing response','No valid paper position']);
});
test('rotated and cropped page positions match PDF viewer coordinates',()=>{
 const page=angle=>({getCropBox:()=>({x:10,y:20,width:200,height:300}),getRotation:()=>({angle})});
 assert.deepEqual(overlayPlacement(page(0)),{x:10,y:20,width:200,height:300,angle:0});
 assert.deepEqual(overlayPlacement(page(90)),{x:210,y:20,width:300,height:200,angle:90});
 assert.deepEqual(overlayPlacement(page(180)),{x:210,y:320,width:200,height:300,angle:180});
 assert.deepEqual(overlayPlacement(page(270)),{x:10,y:320,width:300,height:200,angle:270});
});
test('wraps long scientific and unicode terms without losing characters',()=>{
 const ctx={measureText:t=>({width:[...t].length})};
 assert.deepEqual(wrapCanvasText(ctx,'a b\nαβγδε',3),['a b','αβγ','δε']);
 assert.deepEqual(wrapCanvasText(ctx,'😀😀😀',2),['😀😀','😀']);
});
