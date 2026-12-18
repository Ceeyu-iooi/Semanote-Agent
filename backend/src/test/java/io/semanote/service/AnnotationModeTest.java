package io.semanote.service;

import static org.junit.jupiter.api.Assertions.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

class AnnotationModeTest {
    private final ObjectMapper mapper = new ObjectMapper();

    @Test void validateExplicitModesAndLegacyJobs() throws Exception {
        assertEquals("hybrid", JobService.annotationMode(mapper.readTree("{}")));
        for (String mode : new String[]{"local","hybrid","model"})
            assertEquals(mode,JobService.annotationMode(mapper.createObjectNode().put("mode",mode)));
        for (String invalid : new String[]{"null","true","\"unknown\""})
            assertThrows(io.semanote.api.ApiFailure.class, () -> JobService.annotationMode(mapper.readTree("{\"mode\":"+invalid+"}")));
    }

    @Test void onlyPendingRemoteLayersRequireConsentAndCredentials() throws Exception {
        var tasks = mapper.readTree("[\"pos\",\"paragraphs\"]");
        var retained = mapper.readTree("{\"layers\":{\"pos\":{\"status\":\"success\"},\"segmentation\":{\"status\":\"success\"}}}");
        assertFalse(JobService.usesRemote("local",tasks));
        var six = mapper.readTree("[\"relations\",\"events\",\"sentiment\",\"intent\",\"semantic\",\"errors\"]");
        assertFalse(JobService.usesRemote("local",six));
        assertTrue(JobService.usesRemote("hybrid",six));
        assertTrue(JobService.usesRemote("model",six));
        assertTrue(JobService.usesRemote("model",tasks));
        assertFalse(JobService.usesRemote("hybrid",tasks,retained));
        assertTrue(JobService.usesRemote("model",tasks,mapper.readTree("{\"layers\":{\"pos\":{\"status\":\"success\"}}}")));
    }
}
