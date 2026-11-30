#!/usr/bin/env node
// Explicit one-shot owner-host readback. No install, daemon, network, or workload.
import os from 'node:os';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {assessEconomicHeadroom} from '../../systemia/compute/hardware-inventory.mjs';
if(!/microsoft/i.test(os.release()))throw Error('wsl_environment_required');
function ticks(){
 const fields=fs.readFileSync('/proc/stat','utf8').split('\n')[0].trim().split(/\s+/).slice(1,9).map(Number);
 if(fields.length!==8||fields.some(x=>!Number.isFinite(x)||x<0))throw Error('guest_cpu_sample_invalid');
 return {idle:fields[3]+fields[4],total:fields.reduce((a,b)=>a+b,0)};
}
const before=ticks();
await sleep(1500);
const after=ticks();
const delta=after.total-before.total;
const guestIdle=delta>0?(after.idle-before.idle)/delta:null;
const mem=/^MemAvailable:\s+(\d+)\s+kB$/m.exec(fs.readFileSync('/proc/meminfo','utf8'));
const stat=fs.statfsSync(os.homedir());
const ps="\u0024ErrorActionPreference='Stop'; \u0024o=Get-CimInstance Win32_OperatingSystem; \u0024d=Get-CimInstance Win32_LogicalDisk -Filter \"DeviceID='C:'\"; \u0024c=Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter \"Name='_Total'\"; if(\u0024null -eq \u0024o.FreePhysicalMemory -or \u0024null -eq \u0024d.FreeSpace -or \u0024null -eq \u0024c.PercentIdleTime){throw 'missing host observation'}; [pscustomobject]@{available_mb=[math]::Floor(\u0024o.FreePhysicalMemory/1024);free_gib=[math]::Floor(\u0024d.FreeSpace/1GB);idle_fraction=\u0024c.PercentIdleTime/100}|ConvertTo-Json -Compress";
const host=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',ps],{encoding:'utf8',timeout:15000,maxBuffer:16384});
let h=null;
try{if(host.status===0)h=JSON.parse(host.stdout.trim());}catch{}
const sample={environment:'wsl2_nextgen_review',observed_at:new Date().toISOString(),
 logical_threads:os.availableParallelism(),guest_idle_fraction:guestIdle,
 host_idle_fraction:h?.idle_fraction??null,guest_available_mb:mem?Math.floor(Number(mem[1])/1024):null,
 host_available_mb:h?.available_mb??null,guest_free_gib:stat.bavail*stat.bsize/(1024**3),
 host_free_gib:h?.free_gib??null};
console.log(JSON.stringify({sample,review:assessEconomicHeadroom({sample}),
 limitations:'C: backing-volume assumption must be confirmed; WSL/cgroup reservations, temperature, existing workloads and energy price require separate admission. No third-party workload installed.'},null,2));
