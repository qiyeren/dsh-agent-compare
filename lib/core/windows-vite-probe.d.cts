import cp = require('node:child_process');
declare function isViteEntry(file: string | undefined): boolean;
declare function captureNetworkDrives(options: cp.ExecOptions, callback: (error: cp.ExecException | null, stdout: string | Buffer, stderr: string | Buffer) => void): cp.ChildProcess;
declare function installViteProbeCompatibility(): () => void;
declare const _default: {
    isViteEntry: typeof isViteEntry;
    captureNetworkDrives: typeof captureNetworkDrives;
    installViteProbeCompatibility: typeof installViteProbeCompatibility;
};
export = _default;
