'use client';

import React, { useState } from 'react';
import { Star, Check, Send } from 'lucide-react';
import { TransitBooking } from '@/types';
import { useApp } from '@/context/AppContext';
import { useLanguage } from '@/context/LanguageContext';

interface ServiceRatingCardProps {
  booking: TransitBooking;
}

export const ServiceRatingCard: React.FC<ServiceRatingCardProps> = ({ booking }) => {
  const { rateBooking } = useApp();
  const { t } = useLanguage();

  const [rating, setRating] = useState<number>(booking.rating || 5);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [comment, setComment] = useState<string>(booking.feedback || '');
  const [submitted, setSubmitted] = useState<boolean>(Boolean(booking.rating));

  const quickTags = [
    { key: 'rating.tagPunctual', defaultLabel: 'Punctual Arrival' },
    { key: 'rating.tagClamp', defaultLabel: 'Gentle Clamp Securing' },
    { key: 'rating.tagLift', defaultLabel: 'Hydraulic Lift Care' },
    { key: 'rating.tagPatient', defaultLabel: 'Patient & Friendly' },
    { key: 'rating.tagSmooth', defaultLabel: 'Smooth Transit' },
  ];

  const handleTagClick = (tagLabel: string) => {
    if (comment.includes(tagLabel)) return;
    setComment(prev => (prev ? `${prev}, ${tagLabel}` : tagLabel));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    rateBooking(booking.id, rating, comment);
    setSubmitted(true);
  };

  if (submitted) {
    const savedRating = booking.rating || rating;

    return (
      <div role="status" className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700">
            <Check className="size-5" strokeWidth={2.5} aria-hidden="true" />
          </span>
          <p className="text-sm font-semibold leading-snug text-neutral-900">
            {t('rating.thankYou', 'Thank you for your feedback!')}
          </p>
        </div>
        <div className="flex items-center gap-2.5 rounded-xl bg-amber-50 px-3 py-2">
          <div className="flex items-center gap-1" aria-hidden="true">
            {[1, 2, 3, 4, 5].map(star => (
              <Star
                key={star}
                className={`size-3.5 ${star <= savedRating ? 'fill-amber-500 text-amber-600' : 'text-amber-800/35'}`}
              />
            ))}
          </div>
          <span className="text-xs font-semibold tabular-nums text-amber-950">{savedRating} / 5</span>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border-2 border-amber-200 bg-gradient-to-br from-amber-50/90 to-orange-50/50 p-5 shadow-xs">
      <h4 className="text-sm font-semibold text-neutral-950">
        {t('rating.serviceTitle', 'Rate Your Completed Transit Service')}
      </h4>

      <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
        {/* Star Rating Selector */}
        <div className="flex flex-col items-center justify-center">
          <div className="flex items-center gap-2">
            {[1, 2, 3, 4, 5].map((star) => {
              const isFilled = star <= (hoverRating || rating);
              return (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  onMouseEnter={() => setHoverRating(star)}
                  onMouseLeave={() => setHoverRating(0)}
                  className="p-1 transition-transform hover:scale-125 tap-target"
                >
                  <Star
                    className={`h-7 w-7 transition-colors ${
                      isFilled
                        ? 'fill-amber-400 text-amber-500'
                        : 'text-neutral-300'
                    }`}
                  />
                </button>
              );
            })}
          </div>
          <span className="text-xs font-bold text-amber-900 mt-1">
            {rating === 5 && t('rating.rating5', 'Excellent & Very Caring')}
            {rating === 4 && t('rating.rating4', 'Good & Punctual')}
            {rating === 3 && t('rating.rating3', 'Satisfactory Service')}
            {rating === 2 && t('rating.rating2', 'Needs Improvement')}
            {rating === 1 && t('rating.rating1', 'Unsatisfactory')}
          </span>
        </div>

        {/* Quick Feedback Tags */}
        <div className="flex flex-wrap gap-1.5 justify-center">
          {quickTags.map((tagObj) => {
            const tagLabel = t(tagObj.key, tagObj.defaultLabel);
            return (
              <button
                key={tagObj.key}
                type="button"
                onClick={() => handleTagClick(tagLabel)}
                className="text-[10px] font-bold px-2.5 py-1 rounded-full border border-amber-300 bg-white hover:bg-amber-100 text-amber-900 transition-colors"
              >
                + {tagLabel}
              </button>
            );
          })}
        </div>

        {/* Comment Textarea */}
        <textarea
          rows={2}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder={t('rating.commentPlaceholder', 'Share feedback about your trip…')}
          className="w-full text-xs rounded-xl border border-amber-300 bg-white p-3 focus:outline-none focus:ring-2 focus:ring-amber-500 text-neutral-900 placeholder:text-neutral-400"
        />

        <button
          type="submit"
          className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition-all tap-target"
        >
          <Send className="h-3.5 w-3.5" />
          {t('rating.submitBtn', 'Submit Service Rating')}
        </button>
      </form>
    </div>
  );
};
