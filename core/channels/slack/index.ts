// The Slack channel (outbound + inbound):
// thread replies (./events.ts) and formatting (./format.ts), buttons and the
// signing check (./interactions.ts), console app setup (./setup.ts), and
// outbound request posting (./notifier.ts).
export { SlackNotifier } from './notifier.js'
export { createSlackConnector, parseSlackEvent, type SlackEvent } from './events.js'
export { slackAgentText, slackArgs, slackEscape, toSlackMrkdwn } from './format.js'
export {
  SLACK_ANSWER_ACTION_ID,
  SLACK_ANSWER_BLOCK_ID,
  openSlackAnswerModal,
  parseSlackInteraction,
  replyInSlack,
  replyPrivatelyInSlack,
  slackOutcomeText,
  verifySlackRequest,
  type SlackInteraction,
} from './interactions.js'
export { listSlackChannelMembers, listSlackChannels, slackAppManifest, slackBotIdentity, type SlackBotIdentity, type SlackChannel, type SlackMember } from './setup.js'
