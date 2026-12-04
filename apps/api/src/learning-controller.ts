import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Put, Query, Req, Res,
  StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { MemberUploadGuard, positiveId, read, requireUser } from './access.js';
import { aiConfigured } from './ai-provider.js';
import { assessmentAnswers,assessmentStatus,courseAnalytics,gradeAssessment,startAssessment } from './learning-assessment.js';
import { jobLearning } from './learning-job-fit.js';
import { bookmarkCourse, catalogInput, completeLesson, courseDetail, courseInput, draftVersion, enroll, learningCatalog, pathInput,
  pathOptions, playback, publishCourse, saveCourse, searchCourses } from './learning.js';
import { certificateDetail, certificateVisibility, followPath, listPaths, publishPath, refreshPathCertificates, visibleCertificates } from './learning-paths.js';
import { deleteLearningNote, goalInput, learningHome, learningNotes, noteInput, positionInput,
  saveLearningGoal, saveLearningNote, savePosition } from './learning-progress.js';
import { caseStudy, learnerProject, listReviews, projectInput, reviewInput, reviewProject, shareCaseStudy, showcaseProject, submitProject } from './learning-projects.js';
import { coachInput, coachLesson, discussion, discussionInput, linkOfficeHours, moderateDiscussion, officeHours, postDiscussion,
  rateCourse, reportDiscussion } from './learning-community.js';
import { assignmentInput, assignPath, companyTraining, myTraining, removeAssignment } from './learning-teams.js';
import { deleteExerciseFile, exerciseFile, listExerciseFiles, uploadExerciseFile } from './learning-files.js';
import { resumeDisposition, resumeMaxBytes, type ResumeUpload } from './resume.js';
import { streamConfigured } from './learning-video.js';

const toggle = z.object({ active:z.boolean() });
const idOf = (value: string) => read(positiveId,value);
const active = (value: unknown) => read(toggle,value).active;

@Controller('api/learning')
export class LearningController {
  @Get('catalog')
  async catalog(@Req() request: Request,@Query() query: unknown) {
    return learningCatalog(await requireUser(request),read(catalogInput,query));
  }

  @Get('search')
  async search(@Req() request: Request,@Query('q') query: unknown) {
    await requireUser(request);
    return searchCourses(read(z.string().trim().max(120).default(''),query));
  }

  @Get('home')
  async home(@Req() request: Request) {
    return { ...await learningHome(await requireUser(request)),hostedVideoAvailable:streamConfigured,coachAvailable:aiConfigured };
  }

  @Put('goal')
  async goal(@Req() request: Request,@Body() body: unknown) {
    return saveLearningGoal(await requireUser(request),read(goalInput,body));
  }

  @Get('jobs/:id')
  async job(@Req() request: Request,@Param('id') id: string) {
    return jobLearning(await requireUser(request),idOf(id));
  }

  @Get('courses/:id')
  async course(@Req() request: Request,@Param('id') id: string) {
    return { ...await courseDetail(await requireUser(request),idOf(id)), coachAvailable:aiConfigured };
  }

  @Get('courses/:id/assessment')
  async assessment(@Req() request: Request,@Param('id') id: string) {
    return assessmentStatus(await requireUser(request),idOf(id));
  }

  @Post('courses/:id/assessment')
  async startAssessment(@Req() request: Request,@Param('id') id: string) {
    return startAssessment(await requireUser(request),idOf(id));
  }

  @Post('courses/:id/assessment/:attempt')
  async gradeAssessment(@Req() request: Request,@Param('id') id: string,@Param('attempt') attempt: string,@Body() body: unknown) {
    const user = await requireUser(request);
    const { answers } = read(assessmentAnswers,body);
    const result = await gradeAssessment(user,idOf(id),idOf(attempt),answers);
    if (result?.passed) await refreshPathCertificates(user.id);
    return result;
  }

  @Get('courses/:id/analytics')
  async analytics(@Req() request: Request,@Param('id') id: string) {
    return courseAnalytics(await requireUser(request),idOf(id));
  }

  @Post('courses')
  async draft(@Req() request: Request,@Body() body: unknown) {
    return saveCourse(await requireUser(request),read(courseInput,body));
  }

  @Patch('courses/:id')
  async edit(@Req() request: Request,@Param('id') id: string,@Body() body: unknown) {
    return saveCourse(await requireUser(request),read(courseInput,body),idOf(id));
  }

  @Post('courses/:id/publish')
  async publish(@Req() request: Request,@Param('id') id: string) {
    return publishCourse(await requireUser(request),idOf(id));
  }

  @Post('courses/:id/versions')
  async version(@Req() request: Request,@Param('id') id: string) {
    return draftVersion(await requireUser(request),idOf(id));
  }

  @Get('paths')
  async paths(@Req() request: Request) {
    return listPaths(await requireUser(request));
  }

  @Get('path-options')
  async options(@Req() request: Request) {
    return pathOptions(await requireUser(request));
  }

  @Get('paths/:id')
  async pathDetail(@Req() request: Request,@Param('id') id: string) {
    const [path] = await listPaths(await requireUser(request),idOf(id));
    if (!path) throw new NotFoundException('This learning path is unavailable.');
    return path;
  }

  @Post('paths')
  async path(@Req() request: Request,@Body() body: unknown) {
    return publishPath(await requireUser(request),read(pathInput,body));
  }

  @Put('paths/:id/follow')
  async follow(@Req() request: Request,@Param('id') id: string,@Body() body: unknown) {
    return followPath(await requireUser(request),idOf(id),active(body));
  }

  @Post('courses/:id/enroll')
  async join(@Req() request: Request,@Param('id') id: string) {
    return enroll((await requireUser(request)).id,idOf(id));
  }

  @Post('courses/:id/bookmark')
  async bookmark(@Req() request: Request,@Param('id') id: string,@Body() body: unknown) {
    return bookmarkCourse((await requireUser(request)).id,idOf(id),active(body));
  }

  @Post('courses/:id/lessons/:number/complete')
  async complete(@Req() request: Request,@Param('id') id: string,@Param('number') number: string,@Body() body: unknown) {
    const user = await requireUser(request);
    const { answer } = read(z.object({ answer:z.number().int().min(0).max(2).optional() }),body);
    const result = await completeLesson(user,idOf(id),idOf(number),answer);
    if (result.passed) await refreshPathCertificates(user.id);
    return result;
  }

  @Put('courses/:id/lessons/:number/position')
  async position(@Req() request: Request,@Param('id') id: string,@Param('number') number: string,@Body() body: unknown) {
    return savePosition(await requireUser(request),idOf(id),idOf(number),read(positionInput,body));
  }

  @Get('courses/:id/lessons/:number/playback')
  async video(@Req() request: Request,@Param('id') id: string,@Param('number') number: string) {
    return playback(await requireUser(request),idOf(id),idOf(number));
  }

  @Get('courses/:id/notes')
  async notes(@Req() request: Request,@Param('id') id: string) {
    return learningNotes(await requireUser(request),idOf(id));
  }

  @Post('courses/:id/notes')
  async note(@Req() request: Request,@Param('id') id: string,@Body() body: unknown) {
    return saveLearningNote(await requireUser(request),idOf(id),read(noteInput,body));
  }

  @Patch('courses/:id/notes/:note')
  async editNote(@Req() request: Request,@Param('id') id: string,@Param('note') note: string,@Body() body: unknown) {
    return saveLearningNote(await requireUser(request),idOf(id),read(noteInput,body),idOf(note));
  }

  @Delete('courses/:id/notes/:note')
  async deleteNote(@Req() request: Request,@Param('id') id: string,@Param('note') note: string) {
    return deleteLearningNote(await requireUser(request),idOf(id),idOf(note));
  }

  @Get('courses/:id/exercise-files')
  async files(@Req() request: Request,@Param('id') id: string) {
    return listExerciseFiles(await requireUser(request),idOf(id));
  }

  @Post('courses/:id/exercise-files')
  @UseGuards(MemberUploadGuard)
  @UseInterceptors(FileInterceptor('file',{ limits:{ fileSize:resumeMaxBytes+1,files:1,parts:2 } }))
  async uploadFile(@Req() request: Request,@Param('id') id: string,@UploadedFile() upload?: ResumeUpload) {
    return uploadExerciseFile(await requireUser(request),idOf(id),upload);
  }

  @Get('courses/:id/exercise-files/:file')
  async downloadFile(@Req() request: Request,@Param('id') id: string,@Param('file') file: string,@Res({ passthrough:true }) response: Response) {
    const saved = await exerciseFile(await requireUser(request),idOf(id),idOf(file));
    response.setHeader('X-Content-Type-Options','nosniff');
    return new StreamableFile(saved.content,{ type:saved.mime,disposition:resumeDisposition(saved.filename,'exercise.pdf') });
  }

  @Delete('courses/:id/exercise-files/:file')
  async deleteFile(@Req() request: Request,@Param('id') id: string,@Param('file') file: string) {
    return deleteExerciseFile(await requireUser(request),idOf(id),idOf(file));
  }

  @Get('courses/:id/project')
  async project(@Req() request: Request,@Param('id') id: string) {
    return learnerProject(await requireUser(request),idOf(id));
  }

  @Post('courses/:id/project')
  async submit(@Req() request: Request,@Param('id') id: string,@Body() body: unknown) {
    return submitProject(await requireUser(request),idOf(id),read(projectInput,body));
  }

  @Get('courses/:id/reviews')
  async reviews(@Req() request: Request,@Param('id') id: string) {
    return listReviews(await requireUser(request),idOf(id));
  }

  @Put('projects/:id/review')
  async review(@Req() request: Request,@Param('id') id: string,@Body() body: unknown) {
    return reviewProject(await requireUser(request),idOf(id),read(reviewInput,body));
  }

  @Put('projects/:id/showcase')
  async showcase(@Req() request: Request,@Param('id') id: string,@Body() body: unknown) {
    return showcaseProject(await requireUser(request),idOf(id),active(body));
  }

  @Put('projects/:id/share')
  async share(@Req() request: Request,@Param('id') id: string,@Body() body: unknown) {
    return shareCaseStudy(await requireUser(request),idOf(id),active(body));
  }

  @Get('case-studies/:id')
  async caseStudy(@Req() request: Request,@Param('id') id: string) {
    return caseStudy((await requireUser(request)).id,idOf(id));
  }

  @Get('public/case-studies/:id')
  async publicCaseStudy(@Param('id') id: string) {
    return caseStudy(null,idOf(id));
  }

  @Get('courses/:id/lessons/:number/discussion')
  async questions(@Req() request: Request,@Param('id') id: string,@Param('number') number: string) {
    return discussion(await requireUser(request),idOf(id),idOf(number));
  }

  @Post('courses/:id/lessons/:number/discussion')
  async question(@Req() request: Request,@Param('id') id: string,@Param('number') number: string,@Body() body: unknown) {
    return postDiscussion(await requireUser(request),idOf(id),idOf(number),read(discussionInput,body));
  }

  @Post('courses/:id/lessons/:number/discussion/:item/report')
  async report(@Req() request: Request,@Param('id') id: string,@Param('number') number: string,@Param('item') item: string,@Body() body: unknown) {
    const { reason } = read(z.object({ reason:z.enum(['Spam','Harassment','Off topic','Other']) }),body);
    return reportDiscussion(await requireUser(request),idOf(id),idOf(number),idOf(item),reason);
  }

  @Patch('courses/:id/lessons/:number/discussion/:item')
  async moderate(@Req() request: Request,@Param('id') id: string,@Param('number') number: string,@Param('item') item: string,@Body() body: unknown) {
    return moderateDiscussion(await requireUser(request),idOf(id),idOf(number),idOf(item),active(body));
  }

  @Put('courses/:id/rating')
  async rating(@Req() request: Request,@Param('id') id: string,@Body() body: unknown) {
    return rateCourse(await requireUser(request),idOf(id),read(z.object({ stars:z.number().int().min(1).max(5) }),body).stars);
  }

  @Get('courses/:id/office-hours')
  async hours(@Req() request: Request,@Param('id') id: string) {
    await requireUser(request);
    return officeHours(idOf(id));
  }

  @Put('courses/:id/office-hours/:event')
  async linkHours(@Req() request: Request,@Param('id') id: string,@Param('event') event: string,@Body() body: unknown) {
    return linkOfficeHours(await requireUser(request),idOf(id),idOf(event),active(body));
  }

  @Post('courses/:id/lessons/:number/coach')
  async coach(@Req() request: Request,@Param('id') id: string,@Param('number') number: string,@Body() body: unknown) {
    return coachLesson(await requireUser(request),idOf(id),idOf(number),read(coachInput,body));
  }

  @Get('training')
  async training(@Req() request: Request) {
    return myTraining(await requireUser(request));
  }

  @Get('training/:company')
  async company(@Req() request: Request,@Param('company') company: string) {
    return companyTraining(await requireUser(request),idOf(company));
  }

  @Post('training/:company')
  async assign(@Req() request: Request,@Param('company') company: string,@Body() body: unknown) {
    return assignPath(await requireUser(request),idOf(company),read(assignmentInput,body));
  }

  @Delete('training/:company/assignments/:id')
  async remove(@Req() request: Request,@Param('company') company: string,@Param('id') id: string) {
    return removeAssignment(await requireUser(request),idOf(company),idOf(id));
  }

  @Get('certificates/profile/:profile')
  async profile(@Req() request: Request,@Param('profile') profile: string) {
    await requireUser(request);
    return visibleCertificates(read(z.string().min(1).max(128),profile));
  }

  @Get('certificates/:id')
  async certificate(@Req() request: Request,@Param('id') id: string) {
    return certificateDetail((await requireUser(request)).id,read(z.uuid(),id));
  }

  @Get('verification/:id')
  async verification(@Param('id') id: string) {
    return certificateDetail(null,read(z.uuid(),id));
  }

  @Patch('certificates/:id')
  async visibility(@Req() request: Request,@Param('id') id: string,@Body() body: unknown) {
    return certificateVisibility((await requireUser(request)).id,read(z.uuid(),id),read(z.object({
      active:z.boolean().optional(),publicShare:z.boolean().optional()
    }).refine((input) => input.active!==undefined || input.publicShare!==undefined),body));
  }
}
