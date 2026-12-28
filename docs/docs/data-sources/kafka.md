---
id: kafka
title: Kafka
---

ToolJet can connect to Apache Kafka to show the messages of a topic live in an app, and to produce messages to a topic.

A **Subscribe (live)** query is a live query: instead of returning one result, it stays open and pushes new messages to the app as they arrive. The ToolJet server connects to Kafka; the browser never does, and never receives the broker credentials.

<div style={{paddingTop:'24px'}}>

## Connecting to Kafka

To establish a connection with the Kafka data source, you can either click on the **+ Add new Data source** button located on the query panel or navigate to the **[Data Sources](/docs/data-sources/overview)** page from the ToolJet dashboard and choose Kafka as the data source.

To connect ToolJet with Kafka, you need to provide the following connection details:

- **Brokers**: Comma-separated `host:port` list, for example `broker1:9092,broker2:9092`. The port defaults to 9092. Only `host`, `host:port` or a bracketed IPv6 address (`[::1]:9092`) is accepted: entries with a protocol prefix (`://`), `#`, `@` and similar are rejected.
- **Client ID**: Client ID sent to the brokers (default `tooljet`).
- **Authentication**: **None**, **SASL PLAIN**, **SCRAM-SHA-256** or **SCRAM-SHA-512**. The SASL options need a **Username** and a **Password**.
- **TLS**: Connect over TLS. The options below apply when it is on.
  - **Verify server certificate**: Reject brokers whose certificate cannot be verified (on by default).
  - **CA certificate**: PEM. Leave empty to use the system CAs.
  - **Client certificate** and **Client key**: PEM, for mutual TLS.
- **Allowed topics**: Optional comma-separated topic names, or prefixes ending in `*`. Queries using this data source can only subscribe or produce to matching topics. Empty allows every topic the Kafka user can access. Your Kafka ACLs remain the real security boundary; this is an additional restriction.

Passwords, certificates and keys are stored encrypted.

**Kafka permissions:** the Kafka user needs read and describe access to the topics you subscribe to, and write access to the topics you produce to. Live queries do not join a consumer group or commit offsets, so no consumer group ACL is needed.

### Broker addresses and network protection

ToolJet checks the broker addresses against the server's SSRF protection settings, both the addresses you enter and the addresses the Kafka cluster advertises in its metadata. The advertised addresses are checked before any message is produced or fetched.

:::caution
Known limitation: the Kafka client library opens a TCP connection to the advertised brokers, and performs the initial Kafka protocol handshake (ApiVersion request), while it connects. This happens before ToolJet can check the advertised addresses. No credentials-protected data is produced or fetched from an address that fails the check.
:::

</div>

<div style={{paddingTop:'24px'}}>

## Querying Kafka

1. Click on **+ Add** button of the query manager at the bottom panel of the editor.
2. Select the **Kafka** datasource added in previous step.
3. Choose an operation: **Subscribe (live)** or **Produce**.
4. Click on **Preview** or **Run**.

### Subscribe (live)

| Field | Description |
|---|---|
| Topic | Topic to read. |
| Start from | **New messages only** (default) or **Last N per partition**. |
| N | Number of messages per partition for **Last N per partition**, capped by `QUERY_STREAM_MAX_INITIAL_MESSAGES`. |
| Value format | **JSON** (default) parses each value and keeps it as text if it is not valid JSON. **String** keeps it as text. |
| Key filter | Optional. Only messages with exactly this key are sent. The filter is applied on the server. |
| Keep last | Number of items kept in `data` (default 100), capped by `QUERY_STREAM_MAX_BUFFER_SIZE`. |

Each message is an object with `topic`, `partition`, `offset`, `timestamp`, `key`, `value` and `headers`. A value larger than `QUERY_STREAM_MAX_MESSAGE_BYTES` arrives as `null`, with `truncated: true` and its original `size`.

#### What the query exposes

| Variable | Description |
|---|---|
| `queries.<name>.data` | Rolling buffer of messages, newest last. Bind tables and charts to it. |
| `queries.<name>.rawData` | The latest batch of messages, before any transformation. |
| `queries.<name>.isStreaming` | `true` while the live query is running, including while it reconnects. |
| `queries.<name>.streamStatus` | `connecting`, `open`, `reconnecting`, `closed` or `error`. |
| `queries.<name>.droppedCount` | Number of messages that were not delivered, for example because the topic is faster than the server's rate limit. |

A [transformation](/docs/tutorial/transformations), if enabled, runs on each batch before it is added to the buffer, not on the whole buffer.

If the live query fails, `data` keeps the messages already received.

#### Events

- **Query Success** fires once, when the server opens the stream. This happens before the connection to Kafka is established, so a connection problem can still be reported afterwards.
- **Message received** (`onMessage`) fires once per batch of messages; read the batch from `queries.<name>.rawData`. This event is only available on live queries.
- **Query Failure** fires when the stream stops with an error.

#### Controlling a live query

- **Run query** on a running live query restarts it.
- **Abort query** stops it and keeps `data`. Running it again continues from where it stopped.
- **Reset query** stops it and clears `data`. The next run starts again from the **Start from** setting.
- **Run this query periodically** has no effect on live queries.

#### Page switches and reconnects

- Switching pages closes all live queries. Queries with **Run on page load** reopen on the new page and continue from their last received offsets; they do not fire **Query Success** or **Query Failure** again. Other live queries continue the next time they are run.
- Changing the environment or version in the editor, or restoring history, closes live queries and clears their data. Leaving the app closes them.
- After a network error, a server restart or the maximum stream duration, the app reconnects on its own, waiting longer between attempts (up to 30 seconds), and resumes from the last received offsets. Replay after a gap is limited to `QUERY_STREAM_MAX_INITIAL_MESSAGES` per partition; older messages are counted in `droppedCount`.
- A refused request (for example missing permission, or a stream limit) is not retried.
- If the brokers become unreachable while a stream is open, the stream can stay open without new messages until the brokers return or the stream reaches its maximum duration.

#### Where live queries are not supported

- Workflows.
- Query Library queries.
- The app history (snapshot) view.

In the editor, **Preview** streams into the preview panel. Each preview connection is closed after `QUERY_STREAM_PREVIEW_MAX_DURATION_MS`, after which the editor reconnects; use **Abort query** to stop it.

#### Public apps and permissions

A live query is allowed wherever a normal run of the query is allowed, including public apps. Permissions are re-checked on every reconnect, so a user whose access is removed stops receiving messages at the latest when the stream reaches its maximum duration.

### Produce

Sends one message to a topic.

| Field | Description |
|---|---|
| Topic | Topic to send to. |
| Key | Optional message key. |
| Value | Message value, sent as text. To send an object, pass it as JSON text, for example `{{JSON.stringify(components.form1.data)}}`. |
| Headers | Optional key/value headers. |

The result is `{ "topic": "<topic>", "produced": 1 }`.

</div>

<div style={{paddingTop:'24px'}}>

## Limits

Live queries are limited by the following server environment variables. They are read when the server starts.

All counts are **per server process**: processes do not share counters, so with several servers or pods the total allowed is multiplied.

| Variable | Default | Description |
|---|---|---|
| `QUERY_STREAM_ENABLED` | `true` | `false` turns live queries off. |
| `QUERY_STREAM_MAX_PER_POD` | `200` | Open streams per server process. |
| `QUERY_STREAM_MAX_PER_WORKSPACE` | `50` | Open streams per workspace. |
| `QUERY_STREAM_MAX_PER_USER` | `5` | Open streams per user, or per client IP for anonymous viewers. |
| `QUERY_STREAM_MAX_DURATION_MS` | `3600000` | The server closes a stream after this long and the app reconnects. |
| `QUERY_STREAM_PREVIEW_MAX_DURATION_MS` | `60000` | Same, for editor previews. |
| `QUERY_STREAM_HEARTBEAT_MS` | `25000` | Keep-alive interval (minimum 1000). |
| `QUERY_STREAM_FLUSH_INTERVAL_MS` | `250` | How long messages are collected before being sent as a batch (minimum 10). |
| `QUERY_STREAM_MAX_MESSAGES_PER_SECOND` | `200` | Per stream. Extra messages are dropped and counted. |
| `QUERY_STREAM_MAX_MESSAGE_BYTES` | `65536` | Larger message values are replaced by `null`. |
| `QUERY_STREAM_MAX_BUFFER_SIZE` | `1000` | Upper limit of **Keep last**. |
| `QUERY_STREAM_MAX_INITIAL_MESSAGES` | `100` | Upper limit of messages replayed per partition when a stream opens or resumes. |

</div>

<div style={{paddingTop:'24px'}}>

## Self-hosting notes

- **Use HTTP/2 at the load balancer.** Over HTTP/1.1, browsers allow only about 6 connections per host, and every open live query holds one.
- **Do not buffer `text/event-stream` responses** in proxies or CDNs, and allow long-lived requests. ToolJet sends `X-Accel-Buffering: no` for Nginx.
- **Anonymous viewers of public apps** are limited per client IP, which is taken from proxy headers such as `X-Forwarded-For`. There is no setting for this. A client can forge these headers, so treat the per-IP limit as best effort; the per-workspace and per-process limits still apply. Make sure your load balancer sets the header.
- **Each open stream has its own Kafka consumer** on the server process that serves it. Size the limits and your brokers for the number of concurrent viewers.

</div>
