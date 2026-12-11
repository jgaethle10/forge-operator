"""Offline research benchmark; modeled geometric positions, not observations.
Requires numpy and pyswisseph (review AGPL/commercial license before distribution).
GM from JPL DE440; Moshier analytical ephemeris, no Horizons equivalence claim.
"""
import datetime as dt, json, hashlib
from pathlib import Path
import numpy as np
import swisseph as swe
AU=149597870.7
BODIES=[('Moon',swe.MOON,4902.800118),('Sun',swe.SUN,1.32712440041279419e11),('Mercury',swe.MERCURY,22031.868551),('Venus',swe.VENUS,324858.592),('Mars',swe.MARS,42828.375816),('Jupiter',swe.JUPITER,126712764.1),('Saturn',swe.SATURN,37940584.8418),('Uranus',swe.URANUS,5794556.4),('Neptune',swe.NEPTUNE,6836527.10058)]
FLAGS=swe.FLG_MOSEPH|swe.FLG_TRUEPOS|swe.FLG_J2000|swe.FLG_XYZ|swe.FLG_NONUT

def run():
    start,end=dt.date(2000,1,1),dt.date(2026,1,1)
    dates=[start+dt.timedelta(days=i) for i in range((end-start).days)]
    vectors=np.empty((len(dates),len(BODIES),3))
    for i,d in enumerate(dates):
        jd=swe.julday(d.year,d.month,d.day,0.)
        for j,(_,code,_) in enumerate(BODIES):
            v,flags=swe.calc_ut(jd,code,FLAGS)
            if flags & FLAGS != FLAGS: raise ValueError(('flags',flags,FLAGS))
            vectors[i,j]=np.array(v[:3])*AU
    radii=np.linalg.norm(vectors,axis=-1); assert np.all(np.isfinite(radii)) and np.all(radii>0)
    u=vectors/radii[...,None]; k=np.array([b[2] for b in BODIES])/radii**3
    tensors=k[...,None,None]*(3*u[..., :,None]*u[...,None,:]-np.eye(3))
    assert np.max(np.abs(np.trace(tensors,axis1=-2,axis2=-1)))<1e-20
    p=tensors[:,2:].sum(axis=1); norm=lambda a:np.max(np.abs(np.linalg.eigvalsh(a)),axis=-1)
    ratio=100*norm(p)/(2*k[:,0]); ceiling=100*k[:,2:].sum(axis=1)/k[:,0]
    assert np.all(ratio<=ceiling+1e-12)
    # Unweighted axial alignment: largest eigenvalue of mean direction dyads, 1/3 to 1.
    alignment=np.linalg.eigvalsh(np.einsum('nbi,nbj->nij',u[:,2:],u[:,2:])/7)[:,-1]
    solar=100*k[:,1]/k[:,0]
    def summarize(v):
        i=int(np.argmax(v)); return {'min':float(np.min(v)),'median':float(np.median(v)),'p95':float(np.quantile(v,.95)),'max':float(v[i]),'max_date_UT':str(dates[i])}
    idx=int(np.argmax(alignment)); j=int(np.argmax(ratio))
    report={'model':'Moshier analytical ephemeris via Swiss Ephemeris; no JPL Horizons validation','version':swe.version,'numpy':np.__version__,'flags':FLAGS,'source_sha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),'start':str(start),'end_exclusive':str(end),'daily_epochs':len(dates),'body_vectors':len(dates)*len(BODIES),'planetary_tensor_percent_of_same_day_moon':summarize(ratio),'planetary_scalar_ceiling_percent_of_same_day_moon':summarize(ceiling),'solar_percent_of_same_day_moon':summarize(solar),'alignment_index':summarize(alignment),'pearson_alignment_vs_planetary_ratio':float(np.corrcoef(alignment,ratio)[0,1]),'ratio_on_most_aligned_day_percent':float(ratio[idx]),'alignment_on_max_ratio_day':float(alignment[j]),'terrestrial_outcomes_tested':False,'scientific_validation':False,'limitations':['daily sampling misses subdaily maxima','planetary system GM approximated at body center','no independent DE440 vector comparison','serial dependence; descriptive correlation only']}
    print(json.dumps(report,indent=2)); return report
if __name__=='__main__': run()
