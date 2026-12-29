"""Read-only verifier and portfolio summary for a private Next Discovery ledger."""
import argparse
import json
from portfolio_ledger_v5 import read_events, verify_events, portfolio_report

parser=argparse.ArgumentParser()
parser.add_argument("command",choices=("verify","report"))
parser.add_argument("ledger")
args=parser.parse_args()
rows=read_events(args.ledger)
if args.command=="verify":
    print(json.dumps({"valid":True,"events":len(rows),"head_sha256":verify_events(rows)},indent=2))
else:
    print(json.dumps(portfolio_report(rows),indent=2,sort_keys=True))
