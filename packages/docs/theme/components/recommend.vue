<script setup lang="ts">
import { useI18n } from '../i18n'

const { t } = useI18n()
</script>

<template>
  <div align="center">
    <div class="my-8 w-20% border-t-solid border-t-1px border-gray-300/20" />
    <h1 class="mt-8 text-2xl font-semibold text-center">
      {{ t('recommended-collocation') }}
    </h1>
    <div class="vine-recommend-card w-fit flex flex-row justify-center items-center px-6 py-4 rounded-xl mt-4 gap-4">
      <div class="w-fit flex py2 relative group">
        <div class="group-hover:(bg-gradient-to-tl from-[#bd34fe_50%] to-[#47caff_50%]) recommendation-bg" />
        <a
          class="vine-recommend-link i-logos-vitejs text-3xl cursor-pointer z-2 mx4"
          href="https://vitejs.dev/"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Vite"
        />
      </div>
      <div class="w-fit flex py2 relative group">
        <div class="group-hover:bg-gray-500/50 recommendation-bg" />
        <a
          class="vine-recommend-link i-logos-unocss text-3xl cursor-pointer z-2 mx4"
          href="https://unocss.dev/"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="UnoCSS"
        />
      </div>
      <div class="w-fit flex py2 relative group">
        <div class="group-hover:(bg-gradient-to-tl to-[#4D9DE3_50%] from-[#69ACFF_50%]) recommendation-bg" />
        <a
          class="vine-recommend-link i-logos-visual-studio-code text-3xl cursor-pointer z-2 mx4"
          href="https://code.visualstudio.com/"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="VS Code"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.vine-recommend-card {
  background-color: var(--kawa-c-bg-soft);
  border: 1px solid var(--kawa-c-border);
}

.vine-recommend-link::after {
  content: none !important;
  display: none !important;
}
</style>
