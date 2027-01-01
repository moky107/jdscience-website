import React from "react";

/** The original JD Science mark, with responsive site-wide sizing. */
export function BrandImage({className=""}) {
  return <img className={`jds-brand-image ${className}`.trim()} src="/jdscience-logo.webp"
    width="360" height="302" alt="JD Science Education" decoding="async" />;
}

export default function SiteBrand({label="JD Science",className="",onClick}) {
  return <a href="/" className={`jds-brand ${className}`.trim()} aria-label="JD Science home" onClick={onClick}>
    <BrandImage />
    {label && <span className="jds-brand-text">{label}</span>}
  </a>;
}
