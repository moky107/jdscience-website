import React,{useState,useEffect} from 'react';
import SiteBrand from '../SiteBrand.jsx';
import Worksheet from './Worksheet.jsx';
import {blankSheet} from './worksheet.js';
import './assessment.css';

export default function PublicWorksheet(){
  const [sheet,setSheet]=useState(blankSheet);
  useEffect(()=>{document.title='Printable worksheet | JD Science';},[]);
  return <main className="assess">
    <div className="ac-top">
      <SiteBrand />
      <a href="/assessment">Assessment Centre</a>
    </div>
    <Worksheet sheet={sheet} setSheet={setSheet}/>
  </main>;
}
