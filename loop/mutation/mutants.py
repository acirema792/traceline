# Mutants are read from loop/protections.json so the list lives in one place.
import json, os
_p = json.load(open(os.path.join(os.path.dirname(__file__), '..', 'protections.json')))
M = [(x['id'], x['file'], x['guard'], x['find'], x['replace']) for x in _p['protections']]
