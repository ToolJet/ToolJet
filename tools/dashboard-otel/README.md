# Data Sources dashboard

The [provisioned dashboard](dashboard.json) keeps Apps, Modules, Workflows and Data Sources separate by grouping on `tooljet_dashboard_resource`. Select the `data-source` legend entries for a specific mode. The fetch and render panels only show waited Data Sources views. The all-routes HTTP panel is a pipeline check and includes traffic outside the dashboard.

To check the JSON, Grafana units and mixed-resource PromQL results locally, run `nvm use` and `node tools/dashboard-otel/test-dashboard.cjs` from the repository root. This uses the Compose version of promtool in Docker with synthetic counters and no container network. It requires no live server or telemetry backend.

## PromQL for Explore

The examples below select only Data Sources and omit the local smoke job. The dashboard uses five-minute rates. Generate the exact panel queries, including the shared panels, with `node -e 'for (const p of require("./tools/dashboard-otel/dashboard.json").panels) for (const t of p.targets) if (t.expr) console.log(p.title, t.expr)'`.

### Browser

Readiness measures active query to first commit of current results, split by mode and source. A cached view can still refetch in the background. A waited view may report successful fetch and response-to-commit timings. Browser modes include inline-folder. All three histograms use seconds. Percentiles are bucket estimates and do not add.

```promql
histogram_quantile(0.95, sum by (le,tooljet_dashboard_mode,tooljet_dashboard_source) (
  rate(tooljet_frontend_dashboard_ready_duration_seconds_bucket{tooljet_dashboard_resource="data-source",exported_job!="dashboard-smoke"}[5m])
))
```

For fetch and render use the same expression with `tooljet_frontend_dashboard_fetch_duration_seconds_bucket` and `tooljet_frontend_dashboard_render_duration_seconds_bucket`, respectively, adding `tooljet_dashboard_source="waited"` to the selector.

View mix as a fraction per source and mode follows. Panel 5 displays the cached fraction as a percentage and fills in zero when only waited views exist.

```promql
sum by (tooljet_dashboard_mode,tooljet_dashboard_source) (
  rate(tooljet_frontend_dashboard_ready_duration_seconds_count{tooljet_dashboard_resource="data-source",exported_job!="dashboard-smoke"}[5m])
) / ignoring(tooljet_dashboard_source) group_left
sum by (tooljet_dashboard_mode) (
  rate(tooljet_frontend_dashboard_ready_duration_seconds_count{tooljet_dashboard_resource="data-source",exported_job!="dashboard-smoke"}[5m])
)
```

### Service

Successful phases in seconds include `list` for the whole service after guards. Scope contains branch, permissions and Git checks. Fetch includes parallel page and summary reads. Compare each phase separately. Inline folder requests use the service's folder mode.

```promql
histogram_quantile(0.95, sum by (le,tooljet_dashboard_mode,tooljet_dashboard_phase) (
  rate(tooljet_dashboard_duration_seconds_bucket{tooljet_dashboard_resource="data-source",error_type="",exported_job!="dashboard-smoke"}[5m])
))
```

Mean PostgreSQL calls per successful list exclude guard and session work.

```promql
sum by (tooljet_dashboard_mode) (
  rate(tooljet_dashboard_db_queries_sum{tooljet_dashboard_resource="data-source",error_type="",exported_job!="dashboard-smoke"}[5m])
) / sum by (tooljet_dashboard_mode) (
  rate(tooljet_dashboard_db_queries_count{tooljet_dashboard_resource="data-source",error_type="",exported_job!="dashboard-smoke"}[5m])
)
```

Total list calls per second include errors. Add `error_type="error"` to the selector for failed calls per second. A failure series may be absent until the first failure.

```promql
sum by (tooljet_dashboard_mode) (
  rate(tooljet_dashboard_duration_seconds_count{tooljet_dashboard_resource="data-source",tooljet_dashboard_phase="list",exported_job!="dashboard-smoke"}[5m])
)
```

See the [local HTTP baseline](../../server/test/dashboard-bench/README.md#data-sources-telemetry-baseline) for measured request times and instrumentation costs.
