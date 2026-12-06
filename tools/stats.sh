#!/bin/sh
# Which buttons people use on plts.app/projector, from the Analytics Engine dataset that
# deploy/router.js writes (js/stats.js sends the counts).
#   Run: sh tools/stats.sh [days]       (default 30; needs `cf auth login` with Account Analytics read)
# Rows are sampled, so counts are estimates: _sample_interval scales each row back up.
days=${1:-30}
sql=$(mktemp)
cat > "$sql" <<SQL
SELECT blob1 AS control, SUM(_sample_interval * double1) AS uses,
       SUM(IF(blob2 = 'ru', _sample_interval * double1, 0)) AS in_russian
FROM pleats_projector_clicks
WHERE timestamp > NOW() - INTERVAL '$days' DAY AND blob1 != 'ci-check'
GROUP BY control ORDER BY uses DESC
FORMAT TabSeparatedWithNames
SQL
cf analytics-engine sql query --file "$sql"
rm -f "$sql"
