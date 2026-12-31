package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"slices"
	"strings"
)

const maxKeySize = 2048

var errVault = errors.New("vault")
var errKey = errors.New("key")
var keyFormat = regexp.MustCompile(`^sk-[A-Za-z0-9_-]{16,}$`)
var textModel = regexp.MustCompile(`^(gpt-[4-9]|o[134]($|-)|codex-)`)
var otherModel = regexp.MustCompile(`(audio|tts|image|transcribe|realtime|search|research|moderation|instruct|embedding|chat-latest)`)

// Never follow redirects with a credential or return remote error bodies to the web view.
func openAI(key, endpoint string, body M, out any) error {
	if len(key) > maxKeySize || !keyFormat.MatchString(key) {
		return errKey
	}
	method := http.MethodGet
	var content bytes.Buffer
	if body != nil {
		method = http.MethodPost
		if json.NewEncoder(&content).Encode(body) != nil {
			return errCodex
		}
	}
	req, err := http.NewRequestWithContext(ctx, method, "https://api.openai.com/v1/"+endpoint, &content)
	if err != nil {
		return errCodex
	}
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Content-Type", "application/json")
	client := http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return errors.New("timeout")
		}
		return errCodex
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case 401:
		return errKey
	case 403:
		return errors.New("permission")
	case 400, 404:
		return errors.New("model")
	case 429:
		return errors.New("apiLimit")
	case 200:
		if json.NewDecoder(io.LimitReader(res.Body, 4<<20)).Decode(out) == nil {
			return nil
		}
	}
	return errCodex
}

func apiModels(key string) (M, error) {
	var list struct{ Data []struct{ ID string } }
	if err := openAI(key, "models", nil, &list); err != nil {
		return nil, err
	}
	var ids []string
	for _, item := range list.Data {
		if modelName.MatchString(item.ID) && textModel.MatchString(item.ID) && !otherModel.MatchString(item.ID) {
			ids = append(ids, item.ID)
		}
	}
	if len(ids) == 0 {
		return nil, errors.New("model")
	}
	slices.Sort(ids)
	selected := ids[0]
	for _, id := range []string{"gpt-5-mini", "gpt-4.1-mini", "gpt-4o-mini", "gpt-5"} {
		if slices.Contains(ids, id) {
			selected = id
			break
		}
	}
	var models []M
	for _, id := range ids {
		models = append(models, M{"id": id})
	}
	return M{"api": true, "connected": true, "models": models, "defaultModel": selected}, nil
}

func askAPI(key, instructions, input, model string) (string, error) {
	var response struct {
		Status string
		Output []struct{ Content []struct{ Type, Text string } }
	}
	err := openAI(key, "responses", M{"model": model, "store": false, "instructions": instructions, "input": input}, &response)
	if err != nil {
		return "", err
	}
	if response.Status != "completed" {
		return "", errCodex
	}
	var parts []string
	for _, item := range response.Output {
		for _, part := range item.Content {
			if part.Type == "output_text" {
				parts = append(parts, part.Text)
			}
		}
	}
	answer := strings.TrimSpace(strings.Join(parts, "\n"))
	if answer == "" || len(answer) > 64<<10 {
		return "", errCodex
	}
	return answer, nil
}

func bindAPI(path, key string, previous codexLink) (M, error) {
	info, err := apiModels(key)
	if err != nil {
		return nil, err
	}
	old := ""
	if previous.API {
		old, err = readKey()
		if err != nil {
			return nil, err
		}
	}
	if err = writeKey(key); err != nil {
		return nil, err
	}
	link := codexLink{Account: digest("api:" + key), API: true, DefaultModel: str(info, "defaultModel")}
	if err = saveCodex(path, link); err != nil {
		if restore := writeKey(old); restore != nil {
			return nil, restore
		}
		return nil, err
	}
	info["auto"] = false
	return info, nil
}
