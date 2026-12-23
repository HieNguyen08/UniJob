import { create } from 'zustand';
import type { Job, JobFilter } from '@/types';
import { getJobs } from '@/services/job.service';

interface JobState {
  jobs: Job[];
  isLoading: boolean;
  filters: JobFilter;

  // Actions
  fetchJobs: () => Promise<void>;
  setFilters: (filters: Partial<JobFilter>) => void;
  resetFilters: () => void;
}

const defaultFilters: JobFilter = {
  category: undefined,
  faculty: undefined,
  isUrgent: undefined,
  paymentType: undefined,
  status: 'open',
  searchQuery: '',
  sortBy: 'newest',
};

// Only the newest request may write its result: a slow response for old filters must not replace newer jobs.
let latestRequest = 0;

export const useJobStore = create<JobState>((set, get) => ({
  jobs: [],
  isLoading: false,
  filters: { ...defaultFilters },

  fetchJobs: async () => {
    const request = ++latestRequest;
    const { filters } = get();
    set({ isLoading: true });

    try {
      let jobs = await getJobs(filters);
      if (request !== latestRequest) return;

      // Client-side search filtering (Firestore doesn't support full-text search)
      if (filters.searchQuery) {
        const query = filters.searchQuery.toLowerCase();
        jobs = jobs.filter(
          (job) =>
            job.title.toLowerCase().includes(query) ||
            job.description.toLowerCase().includes(query)
        );
      }

      // Firestore returns newest first; sort is stable, so each group keeps that order
      if (filters.sortBy === 'urgent') jobs = [...jobs].sort((a, b) => Number(b.isUrgent) - Number(a.isUrgent));

      set({ jobs, isLoading: false });
    } catch (error) {
      if (request !== latestRequest) return;
      console.error('Error fetching jobs:', error);
      set({ isLoading: false });
    }
  },

  setFilters: (newFilters) => {
    set((state) => ({
      filters: { ...state.filters, ...newFilters },
      jobs: [],
    }));
    void get().fetchJobs();
  },

  resetFilters: () => {
    set({ filters: { ...defaultFilters }, jobs: [] });
    void get().fetchJobs();
  },
}));
