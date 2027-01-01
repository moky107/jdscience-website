import React, { useId, useRef } from 'react';
import { CircleHelp, Play, X } from 'lucide-react';

const ASSESSMENT = [
  ['Teachers', [
    ['Sign up or sign in', 'First-time teachers select New teacher? Sign up to create an account. Returning teachers sign in.'],
    ['Create an assessment', 'Choose an exam, homework, end-of-topic test, AfL, plenary or unit assignment. Enter the subject and level.'],
    ['Add questions', 'Upload a question paper and marking scheme, enter your own questions or generate questions from topics where available. Check the questions and marks.'],
    ['Set and share', 'Set the dates, time limit and marking options. For exams, choose supervised or strict mode where appropriate. Create the assessment and share its access code or QR code with learners.'],
    ['Mark and release', 'Open View results. Mark submitted work, review flagged answers and adjust marks if needed. Release results and download reports.'],
    ['Create a unit assignment', 'Upload an assignment brief, rubric or both. Learners submit their work as a document; review and release feedback.'],
    ['Create a worksheet', 'Choose Worksheet, add a resource or choose curriculum topics, generate the worksheet and download or print it.'],
  ]],
  ['Learners', [
    ['Join', 'Scan the QR code or enter the assessment code. Enter your surname (first name is optional) and choose a private password of at least 12 characters. Read any red exam warning before starting.'],
    ['Complete and submit', 'Type, select or draw your answers. Answers save automatically; use Save answers whenever needed. Submit when finished.'],
    ['View your results', 'After your teacher releases results, use the original assessment code or QR code, your surname and private password. View your marks, feedback and available downloads.'],
  ]],
];

const MARKIT = [
  ['Teachers', [
    ['Sign up or sign in', 'First-time teachers select New teacher? Sign up to create an account. Returning teachers sign in.'],
    ['Add scripts', 'Open Markit, choose Add scripts and enter the assessment details.'],
    ['Add the marking scheme', 'Upload the question paper and marking scheme, or supply and review marking criteria.'],
    ['Collect the completed work', 'Confirm permission to process it. Upload scans or photos, use Take a photo, or Scan. Capture all pages and check their order before uploading.'],
    ['Check and mark', 'Select Upload work. Check learner names or IDs, question marks, criteria and grade method, then select Mark.'],
    ['Review results', 'Check each learner’s marks and grade. Approve suggested marks or change them where needed. Totals update when saved. Download, print or share the report.'],
    ['Mark more scripts', 'Open an existing Markit job and select Add more scripts to add further learners using the same marking criteria.'],
  ]],
];

export default function HowItWorks({ markit = false }) {
  const id = useId();
  const dialog = useRef(null);
  const video = useRef(null);
  const videoDetails = useRef(null);
  const guideVideo = markit ? 'markit' : 'assessment-centre';
  const title = markit ? 'How Markit works' : 'How the Assessment Centre works';
  const sections = markit ? MARKIT : ASSESSMENT;
  const openGuide = (showVideo = false) => {
    if (!dialog.current?.showModal) {
      if (showVideo) window.location.assign(`/guides/${guideVideo}.mp4`);
      return;
    }
    videoDetails.current.open = showVideo;
    dialog.current.showModal();
    dialog.current.scrollTop = 0;
  };
  return <>
    <div className="acc-guide-buttons">
      <button type="button" className="acc-how-trigger" aria-haspopup="dialog" onClick={() => openGuide()}>
        <CircleHelp size={18} aria-hidden="true" /> How it works
      </button>
      <button type="button" className="acc-how-trigger acc-watch-trigger" aria-haspopup="dialog" onClick={() => openGuide(true)}>
        <Play size={18} aria-hidden="true" /> Watch video
      </button>
    </div>
    <dialog ref={dialog} className="acc-how-dialog" aria-labelledby={id} onClose={() => video.current?.pause()}>
      <div className="acc-how-heading">
        <h2 id={id}>{title}</h2>
        <button type="button" className="acc-icon" aria-label="Close guide" onClick={() => dialog.current?.close()} autoFocus><X size={20} /></button>
      </div>
      <details ref={videoDetails} className="acc-how-video" onToggle={e=>{if(!e.currentTarget.open)video.current?.pause()}}>
        <summary>Watch the video</summary>
        <video ref={video} controls playsInline preload="none" aria-label={title} src={`/guides/${guideVideo}.mp4`}>
          <track kind="captions" src={`/guides/${guideVideo}.vtt`} srcLang="en-GB" label="English"/>
          Your browser does not support video playback.
        </video>
        <a className="acc-guide-video-link" href={`/guides/${guideVideo}.mp4`} target="_blank" rel="noopener noreferrer">Open video in full screen</a>
      </details>
      {sections.map(([label, steps]) => <section key={label} className="acc-how-section">
        {!markit && <h3>{label}</h3>}
        <ol>{steps.map(([heading, detail]) => <li key={heading}>
          <div><strong>{heading}</strong><p>{detail}</p></div>
        </li>)}</ol>
      </section>)}
      <button type="button" className="primary acc-how-done" onClick={() => dialog.current?.close()}>Got it</button>
    </dialog>
  </>;
}
