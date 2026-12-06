#!/bin/sh
# Which buttons people use on plts.app/projector, from the Analytics Engine dataset that
# deploy/router.js writes (js/stats.js sends the counts).
#   Run: sh tools/stats.sh [days]       (default 30; needs `cf auth login` with Account Analytics read)
# Rows are sampled, so counts are estimates: _sample_interval scales each row back up.
days=${1:-30}
sql=$(mktemp)
cat > "$sql" <<SQL
SELECT blob1 AS control, SUM(_sample_interval * double1) AS uses,
       SUM(IF(blob2 = 'ru', _sample_interval * double1, 0.0)) AS in_russian
FROM pleats_projector_clicks
WHERE timestamp > NOW() - INTERVAL '$days' DAY AND blob1 != 'ci-check'
GROUP BY control ORDER BY uses DESC
FORMAT JSON
SQL
cf -q analytics-engine sql query --file "$sql" | python3 -c '
import json, sys
rows = json.load(sys.stdin).get("data", [])
print("%-28s%8s%8s" % ("control", "uses", "in ru"))
for r in rows:
    print("%-28s%8d%8d" % (r["control"], round(float(r["uses"])), round(float(r["in_russian"]))))
print("%d controls" % len(rows) if rows else "no clicks yet")'
rm -f "$sql"
