#!/usr/bin/env python3
"""Explicit local read-only fallback using the existing Revenue Desk schema.
No database creation, updates, external calls, or contact history clearance.
Only minimal matching inputs travel via a private subprocess pipe.
"""
import json
import os
import re
from pathlib import Path
import sqlite3
import sys

MAX_ROWS = 1000
MAX_BYTES = 8 * 1024 * 1024
FIELDS = ('status','stage','state','pain','pain_point','problem','problem_statement',
          'known_problem','buyer_need','stated_need','need','sourceText','source_text',
          'signal_text','signal','original_message','buyer_message','reply','buyer_reply',
          'response_text','followup','next_follow_up','next_followup','follow_up_at',
          'buyer','buyer_name','contact_name','decision_maker','contact_person',
          'contact','contact_email','email','source_url','source_ref','source_message_id',
          'thread_id','email_thread_id','source','sent_at','last_sent_at',
          'outreach_message_id','provider_message_id')
FLAGS = ('opted_out','do_not_contact','contact_suppressed','unfulfilled_commitment','delivery_pending')

def read_snapshot(db, history_targets=False):
    if not db.is_absolute() or db.resolve(strict=True) != db or not db.is_file():
        raise ValueError('desk_db_path_hold')
    if db.stat().st_uid != os.getuid():
        raise ValueError('desk_db_owner_hold')
    with sqlite3.connect(db.as_uri()+'?mode=ro', uri=True, timeout=3) as conn:
        conn.execute('PRAGMA query_only=ON')
        conn.execute('BEGIN')
        for table, expected in (('opportunities', {'id','external_id','body'}),
                                ('sent', {'id','opportunity_id','body','recorded_at'})):
            if conn.execute('SELECT type FROM sqlite_master WHERE name=?',(table,)).fetchone()!=('table',):
                raise ValueError('desk_db_schema_hold')
            if {x[1] for x in conn.execute('PRAGMA table_info('+table+')')} != expected:
                raise ValueError('desk_db_schema_hold')
        total=conn.execute('SELECT count(*) FROM opportunities').fetchone()[0]
        if total>MAX_ROWS:
            raise ValueError('desk_db_capacity_hold')
        result=[]
        size=0
        if history_targets:
            return read_history_targets(conn)
        for identifier, raw, sent in conn.execute(
            'SELECT o.id,o.body,EXISTS(SELECT 1 FROM sent s WHERE s.opportunity_id=o.id) FROM opportunities o ORDER BY o.id LIMIT ?', (MAX_ROWS+1,)):
            if not isinstance(raw,str) or len(raw)>1000000:
                raise ValueError('desk_db_body_hold')
            body=json.loads(raw)
            if not isinstance(body,dict):
                raise ValueError('desk_db_body_hold')
            row={'id':identifier}
            for k in FIELDS:
                v=body.get(k)
                if isinstance(v,str) and v.strip():
                    # Only presence is required for buyer/contact/source fields.
                    if k in ('buyer','buyer_name','contact_name','decision_maker','contact_person','contact','contact_email','email','source_url','source_ref','source_message_id','thread_id','email_thread_id','source','sent_at','last_sent_at','outreach_message_id','provider_message_id'):
                        row[k]='present'
                    elif len(v)<=8000:
                        row[k]=v
                    else:
                        raise ValueError('desk_db_body_hold')
            for k in FLAGS:
                if body.get(k) is True:
                    row[k]=True
            row['sent']=bool(sent or body.get('sent'))
            size+=len(json.dumps(row,ensure_ascii=True))
            if size>MAX_BYTES-10000:
                raise ValueError('desk_db_capacity_hold')
            result.append(row)
        return {'opportunities':result}


EMAIL = re.compile(r"[a-zA-Z0-9.!#$%&'*+/=?^_\x60{}|~-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,63}\Z")
def exact_addresses(value):
    if isinstance(value,str):
        v=value.strip().lower()
        # Only exact bare mailbox or one display-name mailbox; no free-text harvesting.
        m=re.fullmatch(r'[^<>,\r\n]*<([^<>]+)>',v)
        v=m.group(1) if m else v
        return {v} if len(v)<=254 and EMAIL.fullmatch(v) else set()
    if isinstance(value,list) and len(value)<=10:
        return set().union(*(exact_addresses(x) for x in value if isinstance(x,str)))
    if isinstance(value,dict):
        return set().union(*(exact_addresses(value.get(k)) for k in ('email','address') if isinstance(value.get(k),str)))
    return set()

def read_history_targets(conn):
    rows=conn.execute('SELECT id,body FROM opportunities ORDER BY id LIMIT 1001').fetchall()
    history=conn.execute('SELECT opportunity_id,body FROM sent LIMIT 10001').fetchall()
    if len(rows)>1000 or len(history)>10000:
        raise ValueError('desk_db_capacity_hold')
    def parse(raw):
        if not isinstance(raw,str) or len(raw)>1000000:
            raise ValueError('desk_db_body_hold')
        x=json.loads(raw)
        if not isinstance(x,dict):
            raise ValueError('desk_db_body_hold')
        return x
    by_id={}
    for ident,raw in history:
        body=parse(raw)
        targets=set().union(*(exact_addresses(body.get(k)) for k in ('recipient','to','email','recipient_email')))
        by_id.setdefault(ident,set()).update(targets)
    out=[]
    for ident,raw in rows:
        body=parse(raw)
        sid=str(ident)
        if not re.fullmatch(r'[A-Za-z0-9_.:-]{1,160}',sid):
            raise ValueError('desk_db_body_hold')
        # Prefer recorded sent recipients; contact-only is a weaker search clue.
        sent=by_id.get(ident,set())
        contacts=set().union(*(exact_addresses(body.get(k)) for k in ('contact','contact_email','email')))
        targets=sent or contacts
        out.append({'source_id':sid,'targets':sorted(targets) if len(targets)<=4 else [],
                    'basis':'reported_sent_recipient' if sent else 'reported_contact_only' if contacts else 'no_exact_address',
                    'overflow':len(targets)>4})
    return {'opportunities':out}

if __name__=='__main__':
    db=Path.home()/'.local/state/evercraft-revenue-desk/desk.sqlite3'
    try:
        if sys.argv[1:] not in ([],['--history-targets']):
            raise ValueError('desk_db_body_hold')
        print(json.dumps(read_snapshot(db,history_targets=sys.argv[1:]==['--history-targets']),ensure_ascii=True))
    except (ValueError,OSError,sqlite3.Error,RecursionError) as e:
        code=str(e)
        print(code if code in {'desk_db_path_hold','desk_db_owner_hold','desk_db_schema_hold','desk_db_capacity_hold','desk_db_body_hold'} else 'desk_db_read_hold',file=sys.stderr)
        sys.exit(1)
