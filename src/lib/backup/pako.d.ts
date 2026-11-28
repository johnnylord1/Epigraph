declare module "pako" {
  type BinaryInput = Uint8Array | ArrayBuffer | string;

  export class Inflate {
    onData: (chunk: Uint8Array) => void;
    push(data: BinaryInput, mode?: boolean | number): boolean;
  }

  export function gzip(input: BinaryInput): Uint8Array<ArrayBuffer>;
  export function ungzip(input: BinaryInput): Uint8Array<ArrayBuffer>;

  const pako: {
    gzip: typeof gzip;
    ungzip: typeof ungzip;
    Inflate: typeof Inflate;
  };

  export default pako;
}
