"""Loopback-only Conversation Relay protocol prototype; no live Twilio calls."""
import asyncio, json, re, statistics, time
from websockets.asyncio.server import serve
from websockets.asyncio.client import connect

FIELDS = ('machine', 'model', 'part')
class Intake:
    def __init__(self):
        self.fields = {}; self.confirmed = False; self.consent = False
        self.state = 'collecting'; self.sid = None
    def receive(self, m):
        if not isinstance(m, dict): return None
        kind = m.get('type')
        if kind == 'setup' and self.sid is None:
            sid = m.get('callSid')
            if isinstance(sid, str) and re.fullmatch(r'CA[a-fA-F0-9]{32}', sid):
                self.sid = sid
                return 'Tell me your machine, model and part, one at a time.'
            return None
        if self.sid is None or kind != 'prompt' or m.get('last') is not True: return None
        raw = m.get('voicePrompt')
        if not isinstance(raw, str) or len(raw) > 500: return 'Please repeat briefly.'
        text = ' '.join(raw.split()); low = text.casefold()
        if low in ('withdraw consent', 'cancel request'):
            self.fields.clear(); self.confirmed = self.consent = False; self.state = 'withdrawn'
            return 'Request cancelled in this session.'
        if self.state in ('withdrawn', 'review', 'human'):
            return 'This session is closed for intake.'
        if low in ('human', 'agent', 'talk to a person'):
            self.state = 'human'; return 'Human review requested in this session.'
        match = re.fullmatch(r'(machine|model|part)\s+(.+)', text, re.I)
        if match:
            field, value = match.group(1).lower(), match.group(2)
            if len(value) > 160 or any(ord(c)<32 for c in value): return 'Please repeat that field.'
            self.fields[field] = value; self.confirmed = False
            return 'Updated. Please confirm the details again.'
        if low == 'confirm details' and all(self.fields.get(f) for f in FIELDS):
            self.confirmed = True; return 'Confirmed. Say I consent to request review.'
        if low == 'i consent' and self.confirmed:
            self.consent = True; self.state = 'review'
            return 'Request prepared for review in this session. No order placed.'
        if low == 'read back':
            return '; '.join(f + ': ' + self.fields.get(f, 'missing') for f in FIELDS)
        return 'Please provide or correct machine, model or part, or ask for a person.'

async def handler(ws):
    intake = Intake()
    async for raw in ws:
        try: message = json.loads(raw)
        except (ValueError, TypeError): continue
        reply = intake.receive(message)
        if reply is not None:
            await ws.send(json.dumps({'type':'text','token':reply,'last':True}))

async def test():
    checks = []; times = []
    def check(name, ok): checks.append({'name':name,'pass':bool(ok)})
    async with serve(handler, '127.0.0.1', 0, max_size=8192) as server:
        url = 'ws://127.0.0.1:' + str(server.sockets[0].getsockname()[1])
        async with connect(url) as a, connect(url) as b:
            async def send(ws, message):
                t = time.perf_counter_ns(); await ws.send(json.dumps(message))
                response = json.loads(await asyncio.wait_for(ws.recv(), 2)); times.append((time.perf_counter_ns()-t)/1e6)
                assert response['type']=='text' and response['last'] is True
                return response['token']
            def prompt(t, last=True): return {'type':'prompt','voicePrompt':t,'last':last}
            for ws, digit in ((a,'a'),(b,'b')):
                check('setup '+digit,'machine' in await send(ws,{'type':'setup','callSid':'CA'+digit*32}))
            await a.send(json.dumps(prompt('model wrong',False)))
            try: await asyncio.wait_for(a.recv(), .05); check('ignore partial',False)
            except asyncio.TimeoutError: check('ignore partial',True)
            check('partial not stored','model: missing' in await send(a,prompt('read back')))
            check('premature consent blocked','prepared' not in await send(a,prompt('I consent')))
            for phrase in ('machine mower','model ABC-123','part belt'):
                check('set '+phrase,'Updated' in await send(a,prompt(phrase)))
            check('session isolation','model: missing' in await send(b,prompt('read back')))
            check('confirm','Confirmed' in await send(a,prompt('confirm details')))
            check('correct model','Updated' in await send(a,prompt('model ABC-124')))
            check('correction invalidates confirmation','prepared' not in await send(a,prompt('I consent')))
            check('correct readback','ABC-124' in await send(a,prompt('read back')))
            check('reconfirm','Confirmed' in await send(a,prompt('confirm details')))
            check('review','No order placed' in await send(a,prompt('I consent')))
            check('terminal guard','closed' in await send(a,prompt('part blade')))
            check('withdraw','cancelled' in await send(a,prompt('withdraw consent')))
            check('withdraw terminal','closed' in await send(a,prompt('read back')))
            check('human escalation','Human review requested' in await send(b,prompt('human')))
    return {'scope':'local_websocket_mock_transcripts_only','passed':sum(c['pass'] for c in checks),'total':len(checks),'round_trip_count':len(times),'median_round_trip_ms':round(statistics.median(times),3),'checks':checks}

if __name__ == '__main__':
    result = asyncio.run(test()); print(json.dumps(result,indent=2)); raise SystemExit(result['passed']!=result['total'])
