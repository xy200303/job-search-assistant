import { Client } from '@modelcontextprotocol/sdk/client/index.js';

// McpService bridges authorized local stdio MCP servers to the cloud brain via BridgeService.
export class McpService {
  private readonly clients = new Map<string, Client>();

  listConnectedCodes(): string[] {
    return [...this.clients.keys()];
  }
}
