/* Preserve the three home rhythm levels through the merged-question adapter. */
(function(){
 const previousAnswers=v2Answers;
 v2Answers=function(source=answers){
  const result=previousAnswers(source);
  const rhythm=source.homeRhythm;
  const sameChoices=JSON.stringify(source.together)===JSON.stringify(source.homeRhythmChoices);
  if(Number.isInteger(rhythm)&&rhythm>=0&&rhythm<=2&&sameChoices){
   result.activity=[['slow_walks','park_play','sport'][rhythm]];
  }
  return result;
 };
 const previousPick=pick;
 pick=function(key,value){
  if(key==='together'){delete answers.homeRhythm;delete answers.homeRhythmChoices;}
  return previousPick.apply(this,arguments);
 };
 // Explicit home choices are recorded by playful.js. A decorative default
 // must not become an answer or override a later questionnaire selection.
})();
