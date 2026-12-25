import dns from 'node:dns/promises';
import net from 'node:net';
import { isValidTargetHost } from '../src/shared/utils.ts';

export interface DiagnosticResult {
  tool: 'ping' | 'traceroute' | 'port_scan';
  target: string;
  ok: boolean;
  summary: string;
  details: string[];
  timestamp: string;
}

const DEFAULT_PORTS = [22, 53, 80, 443, 161, 8291, 3389, 5060, 8080];

function checkTcpPort(host: string, port: number, timeoutMs = 1500): Promise<{ port: number; open: boolean; latencyMs: number }> {
  return new Promise((resolve) => {
    const start = Date.now();
    const socket = new net.Socket();
    let settled = false;
    const finish = (open: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ port, open, latencyMs: Date.now() - start });
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, host);
  });
}

export async function runNetworkDiagnostic(
  tool: 'ping' | 'traceroute' | 'port_scan',
  rawTarget: string,
  customPorts?: number[]
): Promise<DiagnosticResult> {
  const target = rawTarget.trim();
  const timestamp = new Date().toISOString();

  if (!isValidTargetHost(target)) {
    return {
      tool,
      target,
      ok: false,
      summary: 'آدرس IP یا نام دامنه نامعتبر است.',
      details: ['لطفاً فقط یک آدرس IPv4 یا نام دامنه استاندارد وارد کنید.'],
      timestamp,
    };
  }

  let resolvedIp = target;
  try {
    if (!net.isIP(target)) {
      const lookup = await dns.lookup(target, { family: 4 });
      resolvedIp = lookup.address;
    }
  } catch (err) {
    return {
      tool,
      target,
      ok: false,
      summary: 'خطا در تفکیک نام دامنه (DNS Lookup).',
      details: [err instanceof Error ? err.message : String(err)],
      timestamp,
    };
  }

  if (tool === 'port_scan') {
    const ports = Array.isArray(customPorts) && customPorts.length
      ? customPorts.filter((p) => Number.isInteger(p) && p >= 1 && p <= 65535).slice(0, 12)
      : DEFAULT_PORTS;
    const checks = await Promise.all(ports.map((p) => checkTcpPort(resolvedIp, p, 1400)));
    const openCount = checks.filter((c) => c.open).length;
    return {
      tool,
      target: `${target}${resolvedIp !== target ? ` (${resolvedIp})` : ''}`,
      ok: true,
      summary: `${openCount} پورت باز از مجموع ${checks.length} پورت بررسی‌شده شناسایی شد.`,
      details: checks.map(
        (c) => `TCP/${String(c.port).padEnd(5, ' ')}  ${c.open ? 'OPEN   ' : 'CLOSED '}  (${c.latencyMs} ms)`
      ),
      timestamp,
    };
  }

  if (tool === 'ping') {
    // Safe shell-free TCP RTT probe against common service ports (443, 80, 22)
    const probePort = await Promise.any([
      checkTcpPort(resolvedIp, 443, 1200).then((r) => (r.open ? r.port : Promise.reject())),
      checkTcpPort(resolvedIp, 80, 1200).then((r) => (r.open ? r.port : Promise.reject())),
      checkTcpPort(resolvedIp, 22, 1200).then((r) => (r.open ? r.port : Promise.reject())),
    ]).catch(() => 443);

    const probes = [];
    for (let i = 1; i <= 4; i++) {
      probes.push(await checkTcpPort(resolvedIp, probePort, 1500));
    }
    const avg = Math.round(probes.reduce((acc, p) => acc + p.latencyMs, 0) / probes.length);
    const openHits = probes.filter((p) => p.open).length;
    return {
      tool,
      target: `${target}${resolvedIp !== target ? ` (${resolvedIp})` : ''}`,
      ok: openHits > 0,
      summary:
        openHits > 0
          ? `میزبان در دسترس است — میانگین تاخیر TCP/${probePort}: ${avg}ms (${openHits}/4 موفق).`
          : `پاسخ TCP روی پورت ${probePort} دریافت نشد (ممکن است فایروال یا شبکه مقصد ایزوله باشد).`,
      details: [
        `Resolved IP: ${resolvedIp}`,
        `Probe Method: Safe TCP Connect (No shell exec) on port ${probePort}`,
        ...probes.map((p, idx) => `Seq=${idx + 1}  status=${p.open ? 'REPLY' : 'TIMEOUT'}  time=${p.latencyMs}ms`),
      ],
      timestamp,
    };
  }

  // traceroute — DNS reverse + multi-port reachability summary (safe without raw ICMP sockets/shell)
  let reverseHosts: string[] = [];
  try {
    reverseHosts = await dns.reverse(resolvedIp);
  } catch {
    reverseHosts = ['(PTR record not found)'];
  }
  const corePorts = await Promise.all([80, 443, 22, 53].map((p) => checkTcpPort(resolvedIp, p, 1200)));
  return {
    tool,
    target,
    ok: true,
    summary: `تحلیل مسیر و DNS برای ${resolvedIp} تکمیل شد.`,
    details: [
      `Hop 0  Local NOC Server (Express Engine)`,
      `DNS Resolution: ${target} -> ${resolvedIp}`,
      `Reverse PTR: ${reverseHosts.join(', ')}`,
      ...corePorts.map((p) => `Edge Probe TCP/${p.port}: ${p.open ? `Reachable (${p.latencyMs}ms)` : 'Filtered / No reply'}`),
      'نکته: در محیط کانتینر بدون دسترسی Raw ICMP/NET_RAW، بررسی مسیر بر پایه DNS و پروب ایمن TCP انجام می‌شود.',
    ],
    timestamp,
  };
}
