// Local synthetic fixture. No OS access, model inference, networking or authorization.
export function createSandbox(clock = () => performance.now()) {
  const plan = Object.freeze(['open','fill','scroll','finish']);
  let epoch=0, frame=0, active=false, expires=0, cursor=0, pending=null;
  let app={opened:false,title:'',scroll:0,finished:false};
  let receipts=[];
  const receipt=(status,kind='session')=>{receipts.push({status,kind,epoch,frame});if(receipts.length>100)receipts.shift();return status;};
  const alive=()=>active && clock()<expires;
  const cancel=(reason)=>{active=false;epoch++;pending=null;return receipt(reason);};
  return Object.freeze({
    start(){if(active)cancel('replaced');epoch++;frame++;cursor=0;pending=null;active=true;expires=clock()+60000;app={opened:false,title:'',scroll:0,finished:false};return receipt('started');},
    propose(){if(!alive()){if(active)cancel('expired');return null;}if(pending)return pending;if(cursor>=plan.length)return null;pending=Object.freeze({epoch,frame,kind:plan[cursor]});receipt('proposed',pending.kind);return pending;},
    commit(ticket){if(!alive()){if(active)cancel('expired');return 'inactive';}if(!pending||ticket!==pending||ticket.epoch!==epoch||ticket.frame!==frame)return receipt('rejected');const kind=pending.kind;pending=null;
      if(kind==='open')app.opened=true;
      else if(kind==='fill'&&app.opened)app.title='Synthetic project';
      else if(kind==='scroll'&&app.opened)app.scroll=100;
      else if(kind==='finish'&&app.opened&&app.title&&app.scroll===100)app.finished=true;
      else return cancel('invalid_app_state');
      frame++;cursor++;receipt('applied',kind);if(cursor===plan.length)cancel('completed');return 'applied';},
    stop(){return cancel('stopped');},
    takeover(){return cancel('human_takeover');},
    changeView(){frame++;pending=null;return receipt('view_changed');},
    snapshot(){if(active&&!alive())cancel('expired');return {active,epoch,frame,cursor,pending:pending?.kind??null,app:{...app},receipts:receipts.map(x=>({...x}))};}
  });
}
