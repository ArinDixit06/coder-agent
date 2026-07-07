declare module 'coder-agent/dist/agent.js' {
  export class Agent {
    constructor(
      apiKey: string,
      model?: string,
      memoryScope?: string,
      confirmHandler?: any,
      mode?: string,
      callbacks?: any
    );
    chat(prompt: string, signal?: AbortSignal): Promise<void>;
  }
}

declare module 'coder-agent/dist/tools.js' {
  export function registerCustomTool(definition: any, handler: any): void;
}
