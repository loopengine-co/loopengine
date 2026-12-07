<!-- Vue 3 Approval Inbox component rendering LoopEngine ToolPreview cards -->
<script setup lang="ts">
import { onMounted } from 'vue'
import { useLoopEngine } from './useLoopEngine'

const props = defineProps<{ baseUrl: string; agent: string; reviewerEmail: string }>()
const { pending, refreshPending, decide } = useLoopEngine(props.baseUrl)

onMounted(() => refreshPending(props.agent))
</script>

<template>
  <div class="le-inbox">
    <p v-if="!pending.length">No approvals waiting.</p>

    <article v-for="item in pending" :key="item.pendingId" class="le-card">
      <header>
        <span v-if="item.preview?.impact" :class="['badge', item.preview.impact]">
          {{ item.preview.impact }} impact
        </span>
        <strong>{{ item.preview?.summary ?? `Approve ${item.tool}` }}</strong>
      </header>

      <dl v-if="item.preview?.fields?.length" class="fields">
        <template v-for="f in item.preview.fields" :key="f.label">
          <dt>{{ f.label }}</dt>
          <dd>{{ f.value }}</dd>
        </template>
      </dl>

      <div v-if="item.preview?.diff" class="diff">
        <pre>{{ item.preview.diff.before }}</pre>
        <pre>{{ item.preview.diff.after }}</pre>
      </div>

      <div class="actions">
        <button @click="decide(props.agent, item.pendingId, 'approve', props.reviewerEmail)">Approve</button>
        <button @click="decide(props.agent, item.pendingId, 'deny', props.reviewerEmail)">Deny</button>
      </div>
    </article>
  </div>
</template>
