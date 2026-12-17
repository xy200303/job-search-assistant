package metrics

import (
	"fmt"
	"strings"
	"sync/atomic"
)

// Collector tracks core runtime observability counters & gauges (`AGENTS.md §7.3`)
// in lock-free atomics and exports standard Prometheus text format 0.0.4.
type Collector struct {
	llmRequestsTotal       atomic.Int64
	llmErrorsTotal         atomic.Int64
	llmTTFTMsSum           atomic.Int64
	llmTTFTMsCount         atomic.Int64
	eventsIngestedTotal    atomic.Int64
	eventsCoalescedTotal   atomic.Int64
	eventsCircuitBroken    atomic.Int64
	schedulerSucceeded     atomic.Int64
	schedulerFailed        atomic.Int64
}

var Default = &Collector{}

func (c *Collector) IncLLMRequest() { c.llmRequestsTotal.Add(1) }
func (c *Collector) IncLLMError()   { c.llmErrorsTotal.Add(1) }

func (c *Collector) ObserveTTFT(ms int64) {
	if ms < 0 {
		ms = 0
	}
	c.llmTTFTMsSum.Add(ms)
	c.llmTTFTMsCount.Add(1)
}

func (c *Collector) IncEventIngested()      { c.eventsIngestedTotal.Add(1) }
func (c *Collector) IncEventCoalesced()     { c.eventsCoalescedTotal.Add(1) }
func (c *Collector) IncEventCircuitBroken() { c.eventsCircuitBroken.Add(1) }

func (c *Collector) IncSchedulerRun(succeeded bool) {
	if succeeded {
		c.schedulerSucceeded.Add(1)
	} else {
		c.schedulerFailed.Add(1)
	}
}

func (c *Collector) RenderPrometheus(onlineDesktops int64) string {
	var b strings.Builder
	b.Grow(1024)

	b.WriteString("# HELP aether_up Process liveness\n")
	b.WriteString("# TYPE aether_up gauge\n")
	b.WriteString("aether_up 1\n")

	b.WriteString("# HELP aether_wss_online_desktops Active Electron reverse tool bridge connections\n")
	b.WriteString("# TYPE aether_wss_online_desktops gauge\n")
	fmt.Fprintf(&b, "aether_wss_online_desktops %d\n", onlineDesktops)

	b.WriteString("# HELP aether_llm_requests_total Total upstream LLM invocations\n")
	b.WriteString("# TYPE aether_llm_requests_total counter\n")
	fmt.Fprintf(&b, "aether_llm_requests_total %d\n", c.llmRequestsTotal.Load())

	b.WriteString("# HELP aether_llm_errors_total Total upstream LLM invocation errors\n")
	b.WriteString("# TYPE aether_llm_errors_total counter\n")
	fmt.Fprintf(&b, "aether_llm_errors_total %d\n", c.llmErrorsTotal.Load())

	b.WriteString("# HELP aether_llm_ttft_ms Time-to-first-token summary in milliseconds\n")
	b.WriteString("# TYPE aether_llm_ttft_ms summary\n")
	fmt.Fprintf(&b, "aether_llm_ttft_ms_sum %d\n", c.llmTTFTMsSum.Load())
	fmt.Fprintf(&b, "aether_llm_ttft_ms_count %d\n", c.llmTTFTMsCount.Load())

	b.WriteString("# HELP aether_events_ingested_total Total accepted proactive webhook events\n")
	b.WriteString("# TYPE aether_events_ingested_total counter\n")
	fmt.Fprintf(&b, "aether_events_ingested_total %d\n", c.eventsIngestedTotal.Load())

	b.WriteString("# HELP aether_events_coalesced_total Total storm-coalesced proactive events\n")
	b.WriteString("# TYPE aether_events_coalesced_total counter\n")
	fmt.Fprintf(&b, "aether_events_coalesced_total %d\n", c.eventsCoalescedTotal.Load())

	b.WriteString("# HELP aether_events_circuit_broken_total Proactive events degraded to notify_only by daily budget breaker\n")
	b.WriteString("# TYPE aether_events_circuit_broken_total counter\n")
	fmt.Fprintf(&b, "aether_events_circuit_broken_total %d\n", c.eventsCircuitBroken.Load())

	b.WriteString("# HELP aether_scheduler_runs_total Total scheduled task executions by outcome\n")
	b.WriteString("# TYPE aether_scheduler_runs_total counter\n")
	fmt.Fprintf(&b, "aether_scheduler_runs_total{status=\"succeeded\"} %d\n", c.schedulerSucceeded.Load())
	fmt.Fprintf(&b, "aether_scheduler_runs_total{status=\"failed\"} %d\n", c.schedulerFailed.Load())

	return b.String()
}
