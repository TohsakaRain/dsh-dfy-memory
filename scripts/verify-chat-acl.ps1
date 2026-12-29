$ErrorActionPreference='Stop'
# Run in a fresh PowerShell process from the repository root.
$exe=$env:TEST_DSH_ELECTRON
if(!$exe){$exe='node'}else{$env:ELECTRON_RUN_AS_NODE='1'}
$root=(Get-Item -LiteralPath $env:TEMP).FullName.TrimEnd('\')
$name='dfy-acl-'+[guid]::NewGuid().ToString('N')
$dir=New-Item -ItemType Directory -Path (Join-Path $root $name)
if($dir.Parent.FullName -ne $root -or $dir.LinkType -or $dir.Name -ne $name){throw 'unexpected test path'}
$env:DFY_ACL_DIR=$dir.FullName
$base=Get-Acl -LiteralPath $dir.FullName
$test=@'
import {openChatJournal} from './lib/chat-journal.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const file=process.env.DFY_ACL_DIR+'/probe.sqlite';
const binding={read:()=>({chatSessionId:'test',revision:1,grant:'temp'})};
const open=()=>openChatJournal({file,binding,evidenceOnly:true});
if(process.env.DFY_ACL_EXPECT==='deny'){
 assert.throws(open,e=>['EACCES','EPERM'].includes(e.code));
 assert.ok(!fs.existsSync(file));
 console.log('denied: no file');
}else{
 const db=open();
 assert.ok(db.register({sessionId:'test',revision:1,grant:'temp',origin:'background',requestId:'fixture'}));
 db.close();
 assert.ok(fs.statSync(file).size>0);
 console.log('allowed: committed');
}
'@
try {
 $acl=Get-Acl -LiteralPath $dir.FullName
 $identity=[System.Security.Principal.WindowsIdentity]::GetCurrent().User
 $rule=[System.Security.AccessControl.FileSystemAccessRule]::new($identity,'CreateFiles','Deny')
 $acl.AddAccessRule($rule)
 Set-Acl -LiteralPath $dir.FullName -AclObject $acl
 $env:DFY_ACL_EXPECT='deny'
 $result=$test | & $exe --input-type=module | Out-String
 Write-Output $result
 if($LASTEXITCODE -or $result -notmatch 'denied: no file'){throw 'deny failed'}
 Set-Acl -LiteralPath $dir.FullName -AclObject $base
 $env:DFY_ACL_EXPECT='allow'
 $result=$test | & $exe --input-type=module | Out-String
 Write-Output $result
 if($LASTEXITCODE -or $result -notmatch 'allowed: committed'){throw 'allow failed'}
} finally {
 $check=Get-Item -LiteralPath $dir.FullName
 if($check.FullName -ne (Join-Path $root $name) -or $check.LinkType -or $check.Parent.FullName -ne $root){throw 'unexpected path'}
 Set-Acl -LiteralPath $dir.FullName -AclObject $base
 # Only the known probe file and an empty temporary directory may be removed.
 $probe=Join-Path $check.FullName 'probe.sqlite'
 if(Test-Path -LiteralPath $probe){Remove-Item -LiteralPath $probe -Force}
 [System.IO.Directory]::Delete($check.FullName,$false)
}
