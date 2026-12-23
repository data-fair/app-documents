<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { mdiAlertCircleOutline, mdiFolderSearchOutline } from '@mdi/js'
import DfApplicationError from '@data-fair/lib-vuetify/application-error.vue'
import DfUiNotif from '@data-fair/lib-vuetify/ui-notif.vue'
import DocumentsView from './components/DocumentsView.vue'
import { useConfig } from './composables/config'
import { useGedDataset } from './composables/useGedDataset'

const { t } = useI18n()
const { dataset } = useConfig()
const { provisionError, keyError, datasetNotFound, datasetInfo, ready, ensureDataset } = useGedDataset()

// embedded, the app lets its host paint the background
const embedded = window.self !== window.top

// what the owner can fix in the configuration, reported to data-fair
const configError = computed(() => {
  if (keyError.value) return t(keyError.value.code, { key: keyError.value.key })
  if (!ready.value || !datasetInfo.value) return null
  const keys = new Set((datasetInfo.value.schema ?? []).map(f => f.key))
  return keys.has('path') && keys.has('nom') ? null : t('notGed')
})

// never reported: the rights of the visitor, or a temporary failure
const error = computed(() => {
  if (provisionError.value) return t('provisionError', { error: provisionError.value })
  return ready.value && !datasetInfo.value ? t('unreadable') : null
})

const cannotRender = computed(() => !!configError.value || datasetNotFound.value || !!error.value)

onMounted(ensureDataset)
watch(() => (dataset.value as { href?: string } | undefined)?.href, (href, previous) => {
  if (href !== previous) ensureDataset()
})
watch(cannotRender, (value) => { if (value) window.triggerCapture?.(false) })
</script>

<template>
  <v-app :class="{ 'bg-transparent': embedded }">
    <v-main class="h-screen overflow-hidden">
      <documents-view
        v-if="ready && !cannotRender && datasetInfo"
        :key="(dataset as { href?: string } | undefined)?.href"
        :dataset-info="datasetInfo"
      />
      <template v-else-if="configError || datasetNotFound">
        <df-application-error
          v-if="configError"
          kind="incompleteConfig"
          :detail="configError"
        />
        <df-application-error
          v-else
          kind="datasetNotFound"
        />
        <div class="text-center">
          <v-btn
            color="primary"
            @click="ensureDataset"
          >
            {{ t('retry') }}
          </v-btn>
        </div>
      </template>
      <v-empty-state
        v-else
        :icon="error ? mdiAlertCircleOutline : mdiFolderSearchOutline"
        :title="error ? t('errorTitle') : t('preparing')"
        :text="error ?? t('preparingText')"
      >
        <template #actions>
          <v-btn
            v-if="error"
            color="primary"
            @click="ensureDataset"
          >
            {{ t('retry') }}
          </v-btn>
        </template>
      </v-empty-state>
    </v-main>
    <df-ui-notif />
  </v-app>
</template>

<i18n lang="yaml">
fr:
  preparing: Préparation de la GED…
  preparingText: Création du jeu de données de l'application.
  errorTitle: Impossible d'ouvrir la GED
  provisionError: "Le jeu de données n'a pas pu être préparé : {error}"
  reservedKey: La clé de métadonnée « {key} » est réservée par la GED. Choisissez-en une autre.
  duplicateKey: La clé de métadonnée « {key} » est utilisée plusieurs fois. Donnez une clé différente à chaque métadonnée.
  unreadable: Le jeu de données de la GED n'est pas accessible.
  notGed: Le jeu de données choisi n'a pas les colonnes de la GED (path et nom). Videz la sélection pour que l'application crée le sien.
  retry: Réessayer
en:
  preparing: Preparing the document library…
  preparingText: Creating the application's dataset.
  errorTitle: The document library cannot open
  provisionError: "The dataset could not be prepared: {error}"
  reservedKey: The metadata key "{key}" is reserved by the document library. Choose another one.
  duplicateKey: The metadata key "{key}" is used several times. Give each metadata field its own key.
  unreadable: The document library's dataset cannot be read.
  notGed: The selected dataset lacks the document library columns (path and nom). Clear the selection so that the application creates its own.
  retry: Retry
</i18n>
