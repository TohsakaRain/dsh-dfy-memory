// Test-only preload. Fail even if a rejected optional lookup is caught by the host.
import fs from 'node:fs';
import {registerHooks, syncBuiltinESMExports} from 'node:module';

function check(value) {
  if (!/(?:^|[\\/])(?:qq-bridge|qq-agent-presets|bridge-plugins)(?:[\\/]|$)/i.test(String(value))) return;
  // The temporary Web server is stopped by its parent. A deferred exitCode
  // alone would be lost if the server swallowed the lookup error.
  console.error('Unexpected Bridge access during the standalone P1 test');
  process.exit(1);
}
registerHooks({
  resolve(specifier,context,next){
    check(specifier);
    const result=next(specifier,context);
    check(result.url);
    return result;
  },
});
for (const [api,methods] of [
  [fs,['readFileSync','readFile','openSync','open','existsSync','statSync','lstatSync','readdirSync','createReadStream']],
  [fs.promises,['readFile','open','stat','lstat','readdir']],
]) {
  for(const name of methods){
    const original=api[name];
    api[name]=function(file,...args){
      check(file);
      return original.call(this,file,...args);
    };
  }
}
syncBuiltinESMExports();
