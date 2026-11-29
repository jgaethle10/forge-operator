#!/usr/bin/env python3
"""Read-only outside-in DNS -> TCP -> verified TLS -> HTTP diagnostic.

The old publicly verified DNS address is a *historical* comparison only.
Never writes DNS, touches home services or changes a live release.
"""
import json
import socket
import ssl
import time
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

HOST="fabric.systemiacommandcenters.com"
LAST_VERIFIED_IP="50.46.190.39" # 2026-11-23 GitHub hosted runner
PATH="/infrastructure-watch/"
TIMEOUT=5
results={"host":HOST,"historically_verified_ip":LAST_VERIFIED_IP,
         "dns_ipv4":[],"dns_error":None,"tcp_connections":{},
         "trusted_tls":None,"http_status":None,"control_tcp_443":None,
         "public_reachability_verified":False}

try:
    addresses=socket.getaddrinfo(HOST,443,family=socket.AF_INET,type=socket.SOCK_STREAM)
    ips=sorted(set(row[4][0] for row in addresses))
    results["dns_ipv4"]=ips
except Exception as e:
    results["dns_error"]=type(e).__name__+": "+str(e)[:150]
    ips=[]

for ip in sorted(set(ips+[LAST_VERIFIED_IP])):
    start=time.monotonic()
    try:
        with socket.create_connection((ip,443),timeout=TIMEOUT):
            results["tcp_connections"][ip]={"connected":True,"elapsed_s":round(time.monotonic()-start,2)}
    except Exception as e:
        results["tcp_connections"][ip]={"connected":False,"error":type(e).__name__+": "+str(e)[:130]}

try:
    with socket.create_connection(("github.com",443),timeout=TIMEOUT):
        results["control_tcp_443"]=True
except Exception as e:
    results["control_tcp_443"]=type(e).__name__+": "+str(e)[:100]

if ips:
    try:
        with socket.create_connection((HOST,443),timeout=TIMEOUT) as raw:
            with ssl.create_default_context().wrap_socket(raw,server_hostname=HOST) as secure:
                results["trusted_tls"]={"valid":True,"version":secure.version(),
                                       "peer":str(secure.getpeername()[0])}
    except Exception as e:
        results["trusted_tls"]={"valid":False,"error":type(e).__name__+": "+str(e)[:200]}
    if results["trusted_tls"].get("valid"):
        try:
            req=Request("https://"+HOST+PATH,
                 headers={"User-Agent":"Evercraft-AIW-Public-Readback/1.0"})
            with urlopen(req,timeout=TIMEOUT) as r:
                results["http_status"]=r.status
                results["public_reachability_verified"]=(r.status==200)
        except HTTPError as e:
            results["http_status"]=e.code
        except Exception as e:
            results["http_error"]=type(e).__name__+": "+str(e)[:200]

print("AIW_EDGE_DIAGNOSTIC="+json.dumps(results,sort_keys=True))
print("AIW_PUBLIC_REACHABILITY="+("PASS" if results["public_reachability_verified"] else "FAIL"))
if not results["public_reachability_verified"]:
    raise SystemExit(1)
