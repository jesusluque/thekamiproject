"""Geometry of every moving part, in the object's rest pose, metres: measure.py IN GEO [id ...] (needs pxr)."""
import sys,os,json,re,contextlib
import numpy as np
from concurrent.futures import ProcessPoolExecutor
IN,GEO=(sys.argv+['','',''])[1:3]
def one(i):
    from pxr import Usd,UsdGeom,Gf
    out=os.path.join(GEO,i+'.json')
    if os.path.exists(out): return i,None
    d=os.path.join(IN,i,'')
    if not os.path.exists(d+f'{i}_scene.usdc'): return i,'-'
    fd=os.dup(2);os.dup2(os.open(os.devnull,os.O_WRONLY),2)
    try:
        st=Usd.Stage.Open(d+f'{i}.usda');root='/'+i;xc=UsdGeom.XformCache()
        R=np.array(xc.GetLocalToWorldTransform(st.GetPrimAtPath(root))).reshape(4,4);Ri=np.linalg.inv(R)
        def pts(p):
            A=[]
            for q in Usd.PrimRange(p):
                if q.IsA(UsdGeom.Mesh) and UsdGeom.Imageable(q).ComputePurpose() in('default','render') and UsdGeom.Imageable(q).ComputeVisibility()!='invisible':
                    v=UsdGeom.Mesh(q).GetPointsAttr().Get()
                    if v:
                        v=np.asarray(v,float);M=np.array(xc.GetLocalToWorldTransform(q)).reshape(4,4)@Ri
                        A.append(v@M[:3,:3]+M[3,:3])
            return np.vstack(A) if A else np.zeros((0,3))
        whole=pts(st.GetPrimAtPath(root));o=dict(id=i,lo=whole.min(0).tolist(),hi=whole.max(0).tolist(),ctl=[],joints=[])
        J={}
        for p in st.GetPrimAtPath(root+'/Joints').GetChildren() if st.GetPrimAtPath(root+'/Joints') else []:
            t=p.GetAttribute('fab:type').Get()
            if t not in('revolute','prismatic'):continue
            q=p.GetAttribute('physics:localRot0').Get();ax=Gf.Rotation(Gf.Quatd(q)).TransformDir(Gf.Vec3d(1,0,0))
            b0=p.GetRelationship('physics:body0').GetTargets()[0];b1=p.GetRelationship('physics:body1').GetTargets()[0]
            a=np.array(p.GetAttribute('physics:localPos0').Get(),float);ax=np.array(ax)
            P=pts(st.GetPrimAtPath(b1));e=dict(id=p.GetName(),t=t[0],ax=ax.round(5).tolist(),an=a.round(6).tolist(),b0=b0.name,b1=b1.name,lim=[p.GetAttribute('physics:lowerLimit').Get(),p.GetAttribute('physics:upperLimit').Get()],n=len(P))
            if len(P):
                r=P-a;al=r@ax;rad=r-np.outer(al,ax);rr=np.linalg.norm(rad,axis=1);k=int(rr.argmax())
                c=(P.min(0)+P.max(0))/2
                e.update(lo=P.min(0).round(5).tolist(),hi=P.max(0).round(5).tolist(),r=float(rr.max()),al=[float(al.min()),float(al.max())],tip=rad[k].round(5).tolist(),mean=rad.mean(0).round(5).tolist(),off=float(np.linalg.norm((c-a)-((c-a)@ax)*ax)))
            o['joints'].append(e)
        for c in st.GetPrimAtPath(root+'/Function/Controls').GetChildren():
            r=c.GetRelationship('fab:joint');t=r.GetTargets() if r else []
            o['ctl'].append(dict(id=c.GetAttribute('twin:id').Get(),j=t[0].name if t else None,rg=list(c.GetAttribute('fab:range').Get()),d=c.GetAttribute('twin:default').Get()))
        json.dump(o,open(out,'w'));return i,None
    except Exception as e: return i,repr(e)
    finally: os.dup2(fd,2)
if __name__=='__main__':
    os.makedirs(GEO,exist_ok=True);ids=sys.argv[3:] or sorted(os.listdir(IN))
    with ProcessPoolExecutor(4) as X: R=list(X.map(one,ids))
    print(len(os.listdir(GEO)),[x for x in R if x[1] and x[1]!='-'][:8])
