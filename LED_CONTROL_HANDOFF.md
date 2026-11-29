# StudentIoT4 — LED Control Firmware Handoff

## Scope
This handoff is for OpenCode's ESP32 firmware work only. Do not modify the website, Supabase schema, RLS policies, project settings, or credentials.

## Confirmed hardware
- Board selection in Arduino IDE: ESP32 Dev Module (physical board still needs visual confirmation).
- DHT11: GPIO 4. Preserve existing temperature/humidity telemetry behavior.
- External LED: GPIO 5.
- Built-in LED: GPIO 2 is provisional for a typical ESP32 Dev Module / ESP32-WROOM-32 board. Verify the actual board's onboard LED and polarity before enabling this output.

## Supabase command contract
A separate table, `public.device_commands`, is used. Do not write commands into `public.sensor_readings`.

Poll every 2 seconds (or a similarly modest interval) using the existing Supabase project URL and publishable/anon key. Use HTTPS REST:

```
GET /rest/v1/device_commands?select=id,device_name,target,desired_state,status,expires_at&device_name=eq.ESP32-01&status=eq.pending&expires_at=gt.<UTC_ISO_TIMESTAMP>&order=created_at.asc&limit=10
```

Headers:
- `apikey: <publishable-or-anon-key>`
- `Authorization: Bearer <publishable-or-anon-key>`

Only accept:
- `device_name == "ESP32-01"`
- `target == "external_led"` → GPIO 5
- `target == "builtin_led"` → GPIO 2 (only after physical verification)
- `desired_state` must be boolean
- `status == "pending"`
- `expires_at` must be later than current UTC time

Apply the requested output state, then acknowledge that exact row with:

```
PATCH /rest/v1/device_commands?id=eq.<COMMAND_UUID>&status=eq.pending
```

JSON body:
```json
{"status":"acknowledged","acknowledged_at":"<UTC_ISO_TIMESTAMP>"}
```

Headers must also include:
- `Content-Type: application/json`
- `Prefer: return=minimal`

The database grants the device's anon role only the ability to read unexpired pending commands and update the acknowledgement fields. It cannot insert commands or change the target/state fields. The web dashboard requires an authenticated, allowlisted operator to enqueue commands.

## Reliability requirements
- Expire commands after 60 seconds; never execute expired commands.
- Validate every field before touching a GPIO.
- Acknowledge only after the output has been applied.
- Do not repeatedly apply an already acknowledged command.
- Continue DHT11 sampling and telemetry publishing independently if command polling fails.
- Use bounded reconnect/backoff and concise Serial diagnostics.
- Do not block the main telemetry loop while polling.
- Preserve existing `sensor_readings` payload and DHT11 behavior.

## Security / credential handling
- Never commit Wi-Fi credentials, device passwords, service-role keys, or Supabase secret keys.
- The publishable/anon key is designed for client use but relies on the database's RLS policies.
- Existing prototype firmware used `WiFiClientSecure.setInsecure()`; flag this as a TLS validation risk and do not silently expand its use.
- Do not flash or deploy without the user's explicit approval.

## Required report before flashing
Return:
1. Exact board/module assumption and built-in LED pin/polarity.
2. Changed firmware files.
3. GPIO behavior and command polling/ack logic.
4. Confirmation that DHT11 telemetry remains unchanged.
5. Compile/test results and any unresolved hardware assumptions.
