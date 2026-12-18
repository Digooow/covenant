import { isDevkitAgentEnabled } from './devkit-agent-flag';

describe('isDevkitAgentEnabled', () => {
  it('stays off when the variable is missing, empty or anything but true', () => {
    expect(isDevkitAgentEnabled({})).toBe(false);
    expect(isDevkitAgentEnabled({ DEVKIT_AGENT_ENABLED: '' })).toBe(false);
    expect(isDevkitAgentEnabled({ DEVKIT_AGENT_ENABLED: 'false' })).toBe(false);
    expect(isDevkitAgentEnabled({ DEVKIT_AGENT_ENABLED: '1' })).toBe(false);
  });

  it('turns on only for an explicit true', () => {
    expect(isDevkitAgentEnabled({ DEVKIT_AGENT_ENABLED: 'true' })).toBe(true);
    expect(isDevkitAgentEnabled({ DEVKIT_AGENT_ENABLED: ' TRUE ' })).toBe(true);
  });
});
