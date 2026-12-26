import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Config } from '../config.js'

/** Destino de los comandos TSPL. Implementaciones: spooler de Windows (USB), TCP (red) o ninguna (desarrollo). */
export interface Printer {
  print(data: Buffer): Promise<void>
}

/** Falla al enviar a la impresora (apagada, desconectada, sin permisos...). */
export class PrinterError extends Error {}

/** No imprime: para desarrollo sin impresora. */
export class NullPrinter implements Printer {
  async print(): Promise<void> { /* nada */ }
}

/** Envío RAW por TCP (impresoras de red, puerto 9100). */
export class TcpPrinter implements Printer {
  constructor(private host: string, private port: number, private timeoutMs: number) {}
  print(data: Buffer): Promise<void> {
    return new Promise((resolve, reject) => {
      const sock = createConnection({ host: this.host, port: this.port })
      const fail = (e: Error) => { sock.destroy(); reject(new PrinterError(e.message)) }
      sock.setTimeout(this.timeoutMs, () => fail(new Error('timeout')))
      sock.once('error', fail)
      sock.once('connect', () => sock.end(data, () => resolve()))
    })
  }
}

// Envía un archivo al spooler de Windows con datatype RAW (los comandos TSPL pasan sin que el driver los interprete).
// El nombre de la impresora y el archivo llegan por variables de entorno: nunca se interpolan en el script.
const PS_RAW = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class RawPrint {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public class DOCINFO { [MarshalAs(UnmanagedType.LPWStr)] public string pDocName; [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile; [MarshalAs(UnmanagedType.LPWStr)] public string pDataType; }
  [DllImport("winspool.drv", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool OpenPrinter(string n, out IntPtr h, IntPtr d);
  [DllImport("winspool.drv", SetLastError=true)] public static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool StartDocPrinter(IntPtr h, int l, [In] DOCINFO di);
  [DllImport("winspool.drv", SetLastError=true)] public static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError=true)] public static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError=true)] public static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError=true)] public static extern bool WritePrinter(IntPtr h, byte[] b, int c, out int w);
  public static void Send(string printer, byte[] data) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) throw new Exception("No se pudo abrir la impresora (error " + Marshal.GetLastWin32Error() + ")");
    try {
      var di = new DOCINFO { pDocName = "Don Antonio", pDataType = "RAW" };
      if (!StartDocPrinter(h, 1, di)) throw new Exception("StartDocPrinter fallo (error " + Marshal.GetLastWin32Error() + ")");
      try {
        StartPagePrinter(h);
        int w;
        if (!WritePrinter(h, data, data.Length, out w) || w != data.Length) throw new Exception("WritePrinter fallo (error " + Marshal.GetLastWin32Error() + ")");
        EndPagePrinter(h);
      } finally { EndDocPrinter(h); }
    } finally { ClosePrinter(h); }
  }
}
'@
[RawPrint]::Send($env:LABEL_PRINTER, [System.IO.File]::ReadAllBytes($env:LABEL_FILE))
`

export class WindowsSpoolerPrinter implements Printer {
  constructor(private printerName: string, private timeoutMs: number) {}

  async print(data: Buffer): Promise<void> {
    const dir = await mkdtemp(join(tmpdir(), 'etiqueta-'))
    const file = join(dir, 'label.tspl')
    try {
      await writeFile(file, data)
      await this.run(file)
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  private run(file: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-OutputFormat', 'Text', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(PS_RAW, 'utf16le').toString('base64')],
        { env: { ...process.env, LABEL_PRINTER: this.printerName, LABEL_FILE: file }, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] },
      )
      let stderr = ''
      child.stderr.on('data', (c: Buffer) => { if (stderr.length < 2000) stderr += c.toString() })
      const timer = setTimeout(() => { child.kill(); reject(new PrinterError('timeout')) }, this.timeoutMs)
      child.once('error', (e) => { clearTimeout(timer); reject(new PrinterError(e.message)) })
      child.once('close', (code) => {
        clearTimeout(timer)
        if (code === 0) resolve()
        else reject(new PrinterError(`powershell salió con ${code}: ${stderr.trim()}`))
      })
    })
  }
}

/** Elige la implementación según `PRINTER_DRIVER`. */
export function createPrinter(c: Config): Printer {
  switch (c.printerDriver) {
    case 'windows': return new WindowsSpoolerPrinter(c.printerName, c.printerTimeoutMs)
    case 'tcp': return new TcpPrinter(c.printerHost, c.printerPort, c.printerTimeoutMs)
    default: return new NullPrinter()
  }
}
