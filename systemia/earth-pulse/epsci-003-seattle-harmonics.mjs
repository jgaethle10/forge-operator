// EPSCI-003: NOAA published station harmonic constants, not raw observations.
// https://www.tidesandcurrents.noaa.gov/harcon.html?id=9447130 (retrieved 2026-12-24)
// Five one-year analyses 2000-2024; SA/SSA from twenty-year analyses.
// Rows: name, amplitude ft, phase degrees local, speed degrees/hour.
import {pathToFileURL} from 'node:url';
export const rows=[["M2",3.487,138.9,28.984104],["S2",0.879,156.8,30],["N2",0.702,113.6,28.43973],["K1",2.736,156.5,15.041069],["M4",0.069,97,57.96821],["O1",1.506,143.1,13.943035],["M6",0.03,337.2,86.95232],["MK3",0.118,87.1,44.025173],["S4",0.007,134.3,60],["MN4",0.03,73.3,57.423832],["NU2",0.144,127.4,28.512583],["S6",0,0,90],["MU2",0.112,15.1,27.968208],["2N2",0.075,89.9,27.895355],["OO1",0.102,201.1,16.139101],["LAM2",0.066,174.3,29.455626],["S1",0.069,285,15],["M1",0.079,188.2,14.496694],["J1",0.141,188.7,15.5854435],["MM",0,0,0.5443747],["SSA",0.079,216.3,0.0821373],["SA",0.23,282.9,0.0410686],["MSF",0,0,1.0158958],["MF",0.049,148.2,1.0980331],["RHO",0.049,137.2,13.471515],["Q1",0.239,141.7,13.398661],["T2",0.052,158.4,29.958933],["R2",0.01,130.8,30.041067],["2Q1",0.033,162.7,12.854286],["P1",0.843,156.5,14.958931],["2SM2",0.026,36.3,31.015896],["M3",0.013,190.2,43.47616],["L2",0.161,182.5,29.528479],["2MK3",0.115,65.1,42.92714],["K2",0.259,157,30.082138],["M8",0.003,356.9,115.93642],["MS4",0.039,117.4,58.984104]];
export function analyze(rows){
 if(!Array.isArray(rows)||rows.length!==37||new Set(rows.map(r=>r[0])).size!==37||new Set(rows.map(r=>r[3])).size!==37||rows.some(r=>r.length!==4||typeof r[0]!=="string"||r.slice(1).some(v=>!Number.isFinite(v))||r[1]<0||r[2]<0||r[2]>=360||r[3]<=0))throw Error("invalid harmonic table");
 const m=new Map(rows.map(r=>[r[0],r]));
 const a=k=>m.get(k)[1],w=k=>m.get(k)[3];
 const power=rows.reduce((s,r)=>s+r[1]**2,0);
 const selected=["M2","S2","K1","O1"];
 const sum=selected.reduce((s,k)=>s+a(k)**2,0);
 return {station:"9447130 Seattle WA",table_rows:rows.length,nonzero_constituents:rows.filter(r=>r[1]>0).length,
 selected_harmonics:selected.map(k=>({name:k,amplitude_m:a(k)*.3048,period_hours:360/w(k),asymptotic_variance_share:a(k)**2/power})),
 four_constituent_asymptotic_variance_share:sum/power,
 omitted_asymptotic_rms_m:Math.sqrt((power-sum)/2)*.3048,
 full_asymptotic_rms_m:Math.sqrt(power/2)*.3048,
 form_number:(a("K1")+a("O1"))/(a("M2")+a("S2")),
 semidiurnal_beat_days:360/Math.abs(w("S2")-w("M2"))/24,
 diurnal_beat_days:360/Math.abs(w("K1")-w("O1"))/24,
 two_constituent_semidiurnal_envelope_m:[Math.abs(a("M2")-a("S2"))*.3048,(a("M2")+a("S2"))*.3048],
 limits:["asymptotic orthogonality of distinct fixed-frequency sinusoids; not observed explained variance","no nodal factors or equilibrium arguments","no dated prediction or observed water-level residuals","not flood or navigation guidance"]};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(analyze(rows),null,2));
