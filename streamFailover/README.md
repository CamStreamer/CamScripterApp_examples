# Stream Failover

Keeps a live stream (e.g. YouTube) running when the primary camera goes offline.

-   **Camera A** (primary) streams to the platform and is connected to CamStreamer / Netrex cloud.
-   **Camera B** (backup) runs this package and has a backup stream prepared in CamStreamer App with the same stream key (e.g. full screen graphics "Camera is offline").

The package periodically checks camera A through the cloud:

```
https://<SERIAL_NUMBER>.<DOMAIN>/local/camstreamer/stream_list.cgi?action=get
```

The device access token is sent in the `Authorization: Bearer <TOKEN>` header, so it does not appear in URLs.

A check fails when there is no response within the timeout (2 s by default), the connection fails or the cloud returns an error (HTTP 4xx/5xx or a CamStreamer status other than 200).
HTTP 401/403 means a wrong device access token - it is reported as a configuration error and stream B is left untouched.

Optionally, a stream ID on camera A can be entered. Then the check also fails when camera A responds, but this stream
is not running on it - it is disabled, not active or not found in the stream list (e.g. a GPS geofence script on the
modem disables the stream while the tram is in the depot). The stream state is read from the same `stream_list.cgi`
response, no extra request is made. The stream ID is entered manually, because camera A may be offline during setup
(letter case does not matter). The stream on camera A should use the manual trigger - with a schedule trigger it is
not active outside the scheduled time, so stream B is started.

A CamStreamer stream runs only when it is both enabled and active (started).
After `fails_to_start` consecutive failed checks, stream B is started via `set_stream_active.cgi?stream_id=<ID>&active=1` and `set_stream_enabled.cgi?stream_id=<ID>&enabled=1`.
After `successes_to_stop` consecutive successful checks, stream B is disabled again (`enabled=0`), the active flag is kept.
Stream B should use the manual trigger - other triggers (schedule, I/O) control the active flag on their own.
The real state of stream B is re-read on every check, so a failed request is retried automatically.

Every check of camera A uses a new connection (`Connection: close`) instead of a kept-alive one.

### Stuck checks

Every request has its own timeout, but a request which never ends would stop the watchdog, and the UI would keep showing
the last state of camera A (e.g. online) while stream B is never started. So:

-   A check of camera A which does not finish within the response timeout + 5 s is counted as failed.
-   A read of stream B has a 2 s timeout (per attempt, digest authentication can need two), and one which does not
    finish within 5 s fails. Only one read runs at a time - while it hangs, the next checks do not wait for it.
    A failed read does not block the write: the required state is still sent, but only when it differs from the
    last known state (confirmed by a read or a successful write), not again on every tick. A read during which
    a late write ended does not confirm the state.
-   A write of stream B which does not finish within 15 s fails.
-   A write which missed its deadline and ends later may override a newer one, so the required state is written
    again after it.
-   A request which does not end is not cancelled. While 5 camera A checks or 5 stream B writes are pending, no new
    one of the same kind is sent and it counts as failed.
-   Camera A checks or stream B writes are blocked when no new one can be sent and one is pending for longer than any
    request can take with its timeouts: 60 s (camera A: 2x the response timeout + 5 s if longer). A single hung
    request does not block anything. The UI shows blocked requests. A hung read blocks only the next reads, not
    failover - stream B is shown as unknown then. A read which never ends does not cause a restart, so stream B is
    then controlled without reading its state: it is written when the required state changes, but a change of
    stream B made from outside is not corrected.
-   When the watchdog does not work (blocked requests, or camera A is not being checked) for 5 minutes since it is
    detected (checked every 30 s), the package exits and CamScripter starts it again in about 5 s. The state of
    stream B in CamStreamer is kept, and the check counters with the decision about stream B are saved to
    `restartState.json` in the package data and restored by the start right after the restart (at most 2 minutes
    later, with the same settings; the file is removed when read). Blocked camera A checks still count as failed, so
    the counting goes on across restarts and failover is reached even when the thresholds need longer than one run.
    A restart does not help a frozen event loop, the self-check runs on the same loop.
-   All durations (the wait for the next check, the age of the last check) use a monotonic clock, so a step of the
    system time (e.g. by NTP) does not stop the checks or hide an old check.
-   The UI waits at most 5 s for `/status`, so a backend which does not respond is shown as not responding instead
    of its last status.
-   `/status` and the UI show the age of the last check. When it is older than a regular check could take, the UI
    warns that the watchdog is not checking camera A.
-   Once an hour, a heartbeat with the last state, check statistics and pending requests is logged, so the log shows
    that the watchdog works even when nothing changes.

## Settings

| Setting                             | Description                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------- |
| Camera A - serial number            | Serial number of camera A                                                             |
| Camera A - domain                   | Cloud domain only (no protocol, port or path), default `device-connect.net`           |
| Camera A - device access token      | Device access token of camera A                                                       |
| Camera A - stream ID                | Optional, stream which must be running on camera A (enabled and active)               |
| Camera B - protocol, IP, port, user | Credentials of this camera (used to control CamStreamer App), default 127.0.0.1       |
| Stream B                            | Backup stream selected from CamStreamer App stream list                               |
| Check period                        | How often camera A is checked, 1-3600 s, default 5 s                                  |
| Response timeout                    | Camera A is unavailable without a response, 0.5-60 s and max. the period, default 2 s |
| Failed checks to start stream B     | 1-100, default 3                                                                      |
| Successful checks to stop stream B  | 1-100, default 3                                                                      |

## Development

```
npm install
npm run in:ui
npm run try      # runs the backend with ./localdata/settings.json (set HTTP_PORT to avoid port 80)
npm run start    # UI dev server
npm run zip      # creates stream_failover_X_Y_Z.zip
```
