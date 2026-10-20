-- 0096_review_decision_edited.sql
--
-- A manager reviewing a procedure can now edit it in the moment. Two new review
-- decisions record that: the procedure was edited and republished as a new
-- version, or it was edited in place (minor wording) without republishing.
-- Neither counts as "needs revision", so the procedure leaves the content
-- editor's queue once the review is saved.

alter type public.sop_review_decision add value if not exists 'edited_republished';
alter type public.sop_review_decision add value if not exists 'edited_not_republished';
