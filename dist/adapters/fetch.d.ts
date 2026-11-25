import type { Pay402Engine } from "../engine";
import type { Pay402Request } from "../types";
export type FetchHandler<Args extends unknown[] = unknown[]> = (request: Request, ...rest: Args) => Response | Promise<Response>;
export declare function fromFetchRequest(request: Request): Promise<Pay402Request>;
export declare function withFetch<Args extends unknown[]>(engine: Pay402Engine, handler: FetchHandler<Args>): (request: Request, ...rest: Args) => Promise<Response>;
