// Only local categories may cross the model boundary into logs and history.
const categories=new Map([
  ['NO_ADAPTER','adapter-missing'],['INVALID_CREDENTIAL','model-auth'],
  ['ACCOUNT_QUOTA','model-quota'],['QUOTA','model-quota'],['RATE_LIMIT','model-rate'],
  ['TRANSPORT','model-network'],['SERVER','model-server'],['TIMEOUT','model-timeout'],
  ['EMPTY_RESPONSE','model-empty'],['ABORTED','model-aborted'],
  ...['INVALID_MODEL_INFO','INVALID_MODEL_CONTEXT','INVALID_MODEL_REASONING','INVALID_MODEL_MAX_TOKENS',
    'UNSUPPORTED_REASONING_EFFORT','INVALID_PREPARED_CALL','CONTEXT_WINDOW_EXCEEDED'].map(code=>[code,'model-config'])
]);
export const failureKinds=new Set([...categories.values(),'session-prepare','session-input','model-dispatch',
  'model-stream','model-finish','route-check','save-failed']);
export const prepareSteps=new Set(['service','legacy','resolve','load','header','data','construct','isolation']);

export class ReflectionFailure extends Error {
  constructor(stage,failure,prepareStep) {
    super('unavailable');
    this.detail=categories.get(failure?.code)??stage;
    if(stage==='session-prepare' && prepareSteps.has(prepareStep)) this.prepareStep=prepareStep;
  }
}
