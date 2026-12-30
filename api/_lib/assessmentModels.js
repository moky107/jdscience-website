// Single server-side model policy for every Assessment Centre Responses call.
// Existing environment overrides remain supported, except retired legacy
// families which are deliberately migrated by purpose (not retried).
const roles = {
  legacy: { env: 'ASSESSMENT_AI_MODEL', default: 'gpt-6-luna', effort: 'low', max: 12000 },
  marking: { env: 'ASSESSMENT_MARKING_MODEL', default: 'gpt-6.1-terra', effort: 'low', max: 16000 },
  validator: { env: 'ASSESSMENT_SCAN_VALIDATOR_MODEL', default: 'gpt-6-luna', effort: 'low', max: 16000 },
  draft: { env: 'ASSESSMENT_DRAFT_MODEL', default: 'gpt-6-luna', effort: 'low', max: 16000 },
  research: { env: 'ASSESSMENT_RESEARCH_MODEL', default: 'gpt-6-luna', effort: 'low', max: 5000 },
  worksheet: { env: 'ASSESSMENT_WORKSHEET_MODEL', default: 'gpt-6-luna', effort: 'low', max: 12000 },
};
const knownRetired = /^gpt-(?:4\.1(?:-mini|-nano)?|4o(?:-mini)?)(?:-\d{4}-\d{2}-\d{2})?$/i;
const strip = id => String(id || '').trim().replace(/^openai\//i, '');
const gpt6 = /^gpt-6(?:\.\d+)?-(?:luna|terra|sol|astra)(?:-[a-z0-9-]+)?$/i;
const supportedEfforts = new Set(['none','low','medium','high','xhigh','max']);

export function assessmentModel(role, env=process.env, override) {
  const policy=roles[role];
  if(!policy)throw Error('Unknown assessment AI role.');
  const id=strip(override ?? env[policy.env] ?? '');
  const model=!id||knownRetired.test(id)?policy.default:id;
  if(!/^[a-z0-9][a-z0-9._-]{0,99}$/i.test(model))throw Error('Invalid assessment AI model configuration.');
  return model;
}

export function assessmentModelPair(env=process.env) {
  const primary=assessmentModel('marking',env),validator=assessmentModel('validator',env);
  // Compare canonical IDs even if one environment override used openai/.
  // Do not silently run the same model twice or retry the legacy model.
  if(primary.toLowerCase()===validator.toLowerCase())throw Error('Configure a distinct independent marking validator.');
  return {primary,validator};
}

export function assessmentModelOptions(role,{gateway=false,model,env=process.env,maxOutputTokens}={}) {
  const id=assessmentModel(role,env,model),policy=roles[role];
  const effort=String(env[policy.env+'_REASONING_EFFORT'] || policy.effort).trim().toLowerCase();
  if(gpt6.test(id)&&!supportedEfforts.has(effort))throw Error('Invalid assessment AI reasoning configuration.');
  // Responses max_output_tokens counts both visible and reasoning tokens. Set
  // explicit caps with room for structured JSON and low reasoning. No sampling
  // temperature/top_p options: reasoning models need not accept them.
  const max=maxOutputTokens??policy.max;
  if(!Number.isSafeInteger(max)||max<1||max>128000)throw Error('Invalid assessment AI output budget.');
  return {model:gateway?'openai/'+id:id,...(gpt6.test(id)?{reasoning:{effort}}:{}),max_output_tokens:max};
}
