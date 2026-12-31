import {generateKeyPairSync,sign,verify} from 'node:crypto';

// The ticket commits to binding, direction, attempt and original event.
// Only the synthetic platform fixture holds the signing key.
const payload=(ticket,message,issued)=>Buffer.from(JSON.stringify(['a5-receipt-v1',ticket,message,issued]));

export function mockIssuer(){
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  return {publicKey,issue(ticket,message,issued){
    const platform=String(message);
    const signature=sign(null,payload(ticket,platform,issued),privateKey).toString('hex');
    return {ticket,platform,issued,signature};
  }};
}

export function correction(key,ticket,proof,created,now){
  const {platform,issued,signature}=proof??{};
  if(key?.asymmetricKeyType!=='ed25519' || key.type!=='public' || proof?.ticket!==ticket ||
    typeof platform!=='string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(platform) || platform==='0' ||
    !Number.isSafeInteger(issued) || issued<created || issued>now || now-issued>=300000 ||
    typeof signature!=='string' || !/^[a-f0-9]{128}$/.test(signature) ||
    !verify(null,payload(ticket,platform,issued),key,Buffer.from(signature,'hex')))
    throw Error('Invalid evidence');
  return platform;
}
