import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';

const source=name=>fs.readFileSync(new URL('../src/assessment-centre/'+name,import.meta.url),'utf8');

test('public landing and teacher workspace no longer display duplicate administrative instructions',()=>{
  const markit=source('Markit.jsx'),centre=source('AssessmentCentre.jsx');
  for(const text of ['Mark completed handwritten or printed work without creating an online exam.','Upload work to mark',
    'Basic accounts can mark one completed script at a time. Premium supports batch upload.','Basic · ']){
    assert.ok(!markit.includes(text));
  }
  assert.match(markit,/>Add scripts<\/button>/);
  assert.match(markit,/<MarkitUsage entitlement=\{entitlement\}\/>/);
  assert.match(markit,/disabled=\{!canCreate\}/);
  assert.match(markit,/permission to upload and process/);
  assert.match(markit,/Check the paper total and marking criteria/);
  assert.doesNotMatch(markit,/all marks need teacher approval/);
  assert.doesNotMatch(centre,/Mark external completed work without setting/);
  assert.match(centre,/to="\/assessment-centre\/markit"/);
  assert.match(centre,/View my results/);
  assert.doesNotMatch(centre,/\{config.notice\}/);
});
test('account usage renders as a closed disclosure for basic/premium and hides when no verified entitlement',async()=>{
  const server=await createServer({server:{middlewareMode:true},appType:'custom',configFile:false,logLevel:'silent'});
  try{
    const {default:Usage}=await server.ssrLoadModule('/src/assessment-centre/MarkitUsage.jsx');
    const basic=renderToStaticMarkup(React.createElement(Usage,{entitlement:{plan:'basic',remaining:5,total:5}}));
    assert.match(basic,/<details class="acc-usage no-print"><summary>Account usage<\/summary>/);
    assert.doesNotMatch(basic,/<details[^>]*\bopen\b/);
    assert.match(basic,/5 of 5 free scripts remaining/);
    const premium=renderToStaticMarkup(React.createElement(Usage,{entitlement:{plan:'premium',maxScripts:30}}));
    assert.match(premium,/Up to 30 scripts per job/);assert.doesNotMatch(premium,/<details[^>]*\bopen\b/);
    assert.equal(renderToStaticMarkup(React.createElement(Usage,{entitlement:null})),'');
  }finally{await server.close();}
});
test('learner access and privacy/release terms are retained; teacher marking controls and moderation remain',()=>{
  const learner=source('Learner.jsx'),report=source('Results.jsx'),batch=source('BatchScannedScripts.jsx');
  assert.match(learner,/Surname \(or full name for older assessments\)/);
  assert.match(learner,/Choose a private password/);assert.match(learner,/Confirm password/);assert.doesNotMatch(learner,/Result code supplied by your teacher/);
  assert.match(learner,/Continue \/ view results/);assert.match(report,/No new code is needed/);assert.doesNotMatch(report,/Copy result code/);
  const recovery=source('LearnerReturn.jsx'),assignment=source('Assignment.jsx');
  assert.match(recovery,/Original assessment code/);assert.doesNotMatch(recovery,/Result code from your teacher/);assert.doesNotMatch(assignment,/Result code for released feedback/);
  assert.match(learner,/Assessment terms/);
  assert.match(learner,/awaiting_marking/);assert.match(learner,/awaiting_release/);
  assert.match(learner,/Refresh status/);assert.match(learner,/not on a shared college device/);
  assert.match(report,/MarkitUsage entitlement/);
  assert.match(report,/Provisional grade/);
  assert.match(report,/Recheck flagged/);
  assert.match(report,/Final grade pending mark review/);assert.match(report,/Approve/);
  assert.match(batch,/Do not share it with learners/);
  assert.match(batch,/I checked that the selected scripts belong to the correct learners/);
});
