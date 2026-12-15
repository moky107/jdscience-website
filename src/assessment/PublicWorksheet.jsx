import React,{useState,useEffect} from 'react';
import Worksheet from './Worksheet.jsx';
import {blankSheet} from './worksheet.js';
import './assessment.css';

export default function PublicWorksheet(){
  const [sheet,setSheet]=useState(blankSheet);
  useEffect(()=>{document.title='Printable worksheet | JD Science';},[]);
  return <main className="assess">
    <div className="ac-top">
      <a href="/"><img src="/jdscience-logo.webp" width="50" alt=""/>JD Science</a>
      <a href="/assessment">Assessment Centre</a>
    </div>
    <Worksheet sheet={sheet} setSheet={setSheet}/>
  </main>;
}
