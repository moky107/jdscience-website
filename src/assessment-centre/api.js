import { supabase } from '../supabaseClient.js';
import { ACCEPTED_EXTENSIONS } from './marking.js';
import { learnerStorage } from './learnerAccess.js';

const BASE = '/api/assessment-centre';
const LOCAL_SESSION = 'jdAcTeacher';
let configPromise;

export function getConfig() {
  configPromise ||= fetch(`${BASE}?action=config`)
    .then(r => r.json())
    .catch(() => ({ available: false, notice: 'The Assessment Centre could not be reached. Please check your internet connection and try again.' }));
  return configPromise;
}

const localSession = () => { try { return JSON.parse(localStorage.getItem(LOCAL_SESSION) || 'null'); } catch { return null; } };

export async function teacherToken() {
  const cfg = await getConfig();
  if (cfg.auth === 'local') return localSession()?.token || null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token || null;
}

export async function currentTeacher() {
  const cfg = await getConfig();
  if (!cfg.available) return null;
  if (cfg.auth === 'local') return localSession()?.teacher || null;
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  return user ? { id: user.id, email: user.email, name: user.user_metadata?.full_name || user.user_metadata?.name || '' } : null;
}

export function onTeacherChange(callback) {
  const { data } = supabase.auth.onAuthStateChange(() => currentTeacher().then(callback));
  return () => data?.subscription?.unsubscribe();
}

export async function signIn(email, password) {
  const cfg = await getConfig();
  if (cfg.auth === 'local') {
    const session = await call('signin', { method: 'POST', body: { email, password } });
    localStorage.setItem(LOCAL_SESSION, JSON.stringify(session));
    return session.teacher;
  }
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new Error(/invalid login/i.test(error.message) ? 'Incorrect email address or password.' : error.message);
  return currentTeacher();
}

export async function signUp({ email, password, name, institution, returnPath }) {
  const cfg = await getConfig();
  if (cfg.auth === 'local') {
    const session = await call('signup', { method: 'POST', body: { email, password, name, institution } });
    localStorage.setItem(LOCAL_SESSION, JSON.stringify(session));
    return { teacher: session.teacher };
  }
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(), password,
    options: { data: { full_name: name, institution, role: 'teacher' }, emailRedirectTo: `${location.origin}${returnPath==='/assessment-centre/markit'?returnPath:'/assessment-centre'}` },
  });
  if (error) throw new Error(error.message);
  return data.session ? { teacher: await currentTeacher() } : { confirmEmail: true };
}

export async function signOut() {
  const cfg = await getConfig();
  if (cfg.auth === 'local') localStorage.removeItem(LOCAL_SESSION);
  else await supabase.auth.signOut();
}

export async function call(action, { method = 'GET', query = {}, body, teacher = false, learner = null } = {}) {
  const headers = {};
  if (learner) headers.Authorization = `Bearer ${learner}`;
  if (teacher) {
    const token = await teacherToken();
    if (!token) throw Object.assign(new Error('Please sign in to continue.'), { status: 401 });
    headers.Authorization = `Bearer ${token}`;
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(`${BASE}?${new URLSearchParams({ action, ...query })}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw Object.assign(new Error('You appear to be offline. Please check your connection.'), { status: 0 });
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && teacher && (await getConfig()).auth === 'local') localStorage.removeItem(LOCAL_SESSION);
    throw Object.assign(new Error(data.error || `Something went wrong (${response.status}).`), { status: response.status });
  }
  return data;
}

const MIME = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', odt: 'application/vnd.oasis.opendocument.text', rtf: 'application/rtf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
export const extensionOf = name => String(name || '').split('.').pop().toLowerCase();
export const mimeOf = file => file.type || MIME[extensionOf(file.name)] || 'application/octet-stream';

function send(method, url, file, headers, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    xhr.upload.onprogress = e => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve(xhr.responseText) : reject(Object.assign(new Error(parseError(xhr.responseText) || `Upload failed (${xhr.status}).`), { status: xhr.status })));
    xhr.onerror = () => reject(Object.assign(new Error('Upload failed.'), { status: 0 }));
    xhr.send(file);
  });
}
const parseError = text => { try { return JSON.parse(text).error; } catch { return ''; } };

/** Uploads straight to private storage when possible, otherwise through the API (up to about 4 MB). */
export async function uploadFile(file, onProgress, purpose) {
  if (!ACCEPTED_EXTENSIONS.includes(extensionOf(file.name))) throw new Error('Please choose a PDF, Word document or image (PDF, DOC, DOCX, ODT, RTF, PNG, JPG, WEBP or GIF).');
  if (file.size > 30 * 1024 * 1024) throw new Error('Files must be 30 MB or smaller.');
  if (!file.size) throw new Error('That file is empty.');
  const type = mimeOf(file);
  const target = await call('upload-url', { method: 'POST', teacher: true, body: { name: file.name, type, size: file.size, ...(purpose?{purpose}:{}) } });
  if (target.url) {
    try {
      await send('PUT', target.url, file, { 'Content-Type': type }, onProgress);
      return { key: target.key, name: file.name, type };
    } catch (error) {
      if (file.size > target.maxProxyUpload) throw new Error('The upload could not be completed. Please check your connection, or try a smaller file (under 4 MB).');
    }
  }
  if (file.size > target.maxProxyUpload) throw new Error('This file is larger than 4 MB. Please compress it or save it as a smaller PDF.');
  const token = await teacherToken();
  const text = await send('POST', `${BASE}?${new URLSearchParams({ action: 'upload', name: file.name, type, ...(purpose?{purpose}:{}) })}`, file, { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' }, onProgress);
  return { key: JSON.parse(text).key, name: file.name, type };
}

// Session-only by default for classroom devices; longer retention requires personal-device opt-in.
const deviceLearner=()=>learnerStorage(localStorage,sessionStorage);
export const learnerToken=id=>deviceLearner().token(id);
export const savedLearnerToken=id=>deviceLearner().savedToken(id);
export const legacyLearnerToken=id=>deviceLearner().legacyToken(id);
export const rememberLearner=(id,token,code,persistent=false)=>deviceLearner().remember(id,token,code,persistent);
export const lastLearnerFor=code=>deviceLearner().lastFor(code);
export const forgetLearner=id=>deviceLearner().forget(id);

export const formatDateTime = value => value ? new Date(value).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
export const formatTime = value => value ? new Date(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';

