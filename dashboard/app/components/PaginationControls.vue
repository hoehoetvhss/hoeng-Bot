<template>
    <div class="flex items-center justify-between gap-4">
        <button
            class="flex min-w-[110px] items-center justify-center gap-2 rounded-xl bg-hover px-5 py-2 text-sm font-medium text-snow transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="disabled || page <= 1"
            @click="$emit('change', page - 1)"
        >
            <Icon name="lucide:chevron-left" class="size-4" />
            {{ $t('common.previous') }}
        </button>

        <span class="text-sm text-sub">
            <template v-if="totalPages > 0">{{ $t('common.pageOf', { page, total: totalPages }) }}</template>
            <template v-else>{{ $t('common.noPages') }}</template>
        </span>

        <button
            class="flex min-w-[110px] items-center justify-center gap-2 rounded-xl bg-hover px-5 py-2 text-sm font-medium text-snow transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="disabled || totalPages === 0 || page >= totalPages"
            @click="$emit('change', page + 1)"
        >
            {{ $t('common.next') }}
            <Icon name="lucide:chevron-right" class="size-4" />
        </button>
    </div>
</template>

<script setup lang="ts">
defineProps<{
    page: number;
    totalPages: number;
    disabled?: boolean;
}>();

defineEmits<{
    (event: 'change', page: number): void;
}>();
</script>
